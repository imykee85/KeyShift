// Nightly checks and the Monday digest. Each alert is recorded once per kind, key and day (unique dedupe), so running the job twice sends nothing twice.
import { db } from "./db";
import { dayStr, daysBetweenDates, listKeys, type KeyView } from "./inventory";
import { isPaid } from "./plan";
import { open } from "./secret-box";
import { sendEmail, sendSlack } from "./notify";
import { digestText } from "./core/messages";
import { itemsFor, spikeText } from "./core/items";

const appUrl = () => process.env.NEXT_PUBLIC_APP_URL || "https://usekeyshift.dev";

/** Local weekday and hour in the workspace's time zone. */
function localNow(tz: string, now: Date) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", hour12: false }).formatToParts(now);
    return { weekday: parts.find((p) => p.type === "weekday")?.value, hour: Number(parts.find((p) => p.type === "hour")?.value) % 24 };
  } catch { return { weekday: now.toUTCString().slice(0, 3), hour: now.getUTCHours() }; }
}

/** What is wrong with where this key sits, in words, or null. */
function exposureText(k: KeyView): string | null {
  if (k.public) return "is reachable from the browser. Rotate it and move it server-side.";
  const at = k.locations.find((l) => l.publicRepo) ?? k.locations.find((l) => l.gitTracked && !l.inHistory) ?? k.locations.find((l) => l.gitTracked);
  if (at) return `${at.inHistory ? "was deleted from the files but is still readable in the git history of" : "is committed to"} ${at.publicRepo ? "a public repo: " : ""}${at.ref}. Rotate it now; removing the file is not enough.`;
  return k.hardcoded ? "is hardcoded in source. Move it to an environment variable and rotate it." : null;
}

/** `digest: false` sends only the per-key alerts, right after something changed. */
export async function runOrg(orgId: string, now = new Date(), o: { digest?: boolean } = {}) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const paid = isPaid(org, now);
  const keys = (await listKeys(orgId)).filter((k) => k.live !== "dead"); // a key its provider rejects needs no reminders
  const today = dayStr(now);
  let slack: string | null = null;
  try { slack = paid && org.slackWebhookEnc ? open(org.slackWebhookEnc) : null; } catch { console.error("slack webhook could not be opened for", orgId); }
  const sent: string[] = [];

  for (const k of keys) {
    const fire: { kind: string; severity: string; dedupe: string; text: string }[] = [];
    if (paid && k.activeSpike) fire.push({ kind: "spend_spike", severity: "critical", dedupe: `spike:${k.id}:${today}`, text: `🔴 Spend spike: ${k.label} ${k.last4 ? `(…${k.last4})` : "(in Vercel)"} ${spikeText(k)}` });
    const why = exposureText(k);
    if (why) fire.push({ kind: "exposure", severity: "critical", dedupe: `exposure:${k.id}${k.lastRotatedAt ? `:${k.lastRotatedAt}` : ""}${k.publicRepo ? ":public" : ""}${k.live === "live" ? ":live" : ""}`, text: `🔴 ${k.label} ${k.last4 ? `(…${k.last4})` : "(in Vercel)"} ${why}${k.live === "live" ? ` We tested it and it still works at ${k.providerName}.` : ""}` });
    // No rotation date on record: count from the day it was added, so it still gets a reminder.
    if (!k.lastRotatedAt && daysBetweenDates(k.createdAt, now) >= k.rotationDays) fire.push({ kind: "rotation_due", severity: "warn", dedupe: `due:${k.id}:never`, text: `🟡 ${k.label} ${k.last4 ? `(…${k.last4})` : "(in Vercel)"} has been tracked for ${daysBetweenDates(k.createdAt, now)} days with no rotation on record (${k.rotationDays}-day policy).` });
    if (k.risk.dueInDays !== null && k.risk.dueInDays <= 0) fire.push({ kind: "rotation_due", severity: k.risk.dueInDays < 0 ? "warn" : "info", dedupe: `due:${k.id}:${k.lastRotatedAt}`, text: `🟡 ${k.label} ${k.last4 ? `(…${k.last4})` : "(in Vercel)"} is due for rotation (${k.rotationDays}-day policy).` });
    for (const f of fire) {
      const created = await db.alert.createMany({ data: [{ orgId, keyId: k.id, kind: f.kind, severity: f.severity, dedupe: f.dedupe, payload: { text: f.text } }], skipDuplicates: true });
      if (!created.count) continue;
      let ok = false;
      if (slack) ok = await sendSlack(slack, f.text + `\n<${appUrl()}/app/keys/${k.id}|Open in KeyShift>`);
      if (!ok && org.alertEmail) ok = await sendEmail(org.alertEmail, `KeyShift: ${f.text.replace(/^\W+/, "").slice(0, 80)}`, `${f.text}\n\n${appUrl()}/app/keys/${k.id}`);
      if (ok) { await db.alert.update({ where: { orgId_dedupe: { orgId, dedupe: f.dedupe } }, data: { sentAt: new Date() } }); sent.push(f.kind); }
    }
  }

  // Weekly digest on Monday in the workspace's time zone, once a week. The job runs daily at 13:00 UTC on Vercel's free plan (still Monday
  // morning-to-night from Los Angeles to Tokyo); on Pro it can run hourly and the 09:00 local rule below picks the right hour.
  const { weekday, hour } = localNow(org.timezone, now);
  const due = o.digest !== false && weekday === "Mon" && hour >= 6 && (!org.lastDigestAt || now.getTime() - org.lastDigestAt.getTime() > 5 * 86_400_000);
  if (due && keys.length && (slack || org.alertEmail)) {
    const items = itemsFor(keys);
    const open = await db.incident.findMany({ where: { orgId, status: "open" }, include: { keys: { select: { state: true } } } });
    for (const i of open) { const t = i.keys.filter((k) => k.state !== "not_affected"); items.unshift({ severity: "critical", label: `Incident: ${i.sourceName}`, last4: "", text: `${t.filter((k) => k.state !== "to_rotate").length}/${t.length} keys rotated.` }); }
    const text = digestText({ date: now, toRotate: keys.filter((k) => k.risk.dueInDays === null || k.risk.dueInDays <= 0).length, spikes: keys.filter((k) => k.activeSpike).length, exposed: keys.filter((k) => k.public || k.hardcoded || k.committed).length, items, appUrl: appUrl() });
    const ok = (slack && (await sendSlack(slack, text))) || (org.alertEmail && (await sendEmail(org.alertEmail, "KeyShift weekly", text.replace(/\*/g, "").replace(/<([^|]+)\|[^>]+>/g, "$1"))));
    if (ok) { await db.org.update({ where: { id: orgId }, data: { lastDigestAt: now } }); sent.push("digest"); }
  }
  return sent;
}

export async function runAll(now = new Date()) {
  const orgs = await db.org.findMany({ where: { keys: { some: {} } }, select: { id: true } });
  const out: Record<string, string[]> = {};
  for (const o of orgs) { try { out[o.id] = await runOrg(o.id, now); } catch (e) { console.error("alert job failed for", o.id, e instanceof Error ? e.message : ""); } }
  return out;
}
