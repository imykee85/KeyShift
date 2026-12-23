import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/http";
import { requireAdmin, session } from "@/lib/session";
import { planOf } from "@/lib/plan";
import { audit } from "@/lib/audit";
import { seal } from "@/lib/secret-box";
import { validSlackWebhook } from "@/lib/notify";

export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  const s = await session();
  const o = await db.org.findUniqueOrThrow({ where: { id: s.orgId } });
  return json({ name: o.name, timezone: o.timezone, aiRotationDays: o.aiRotationDays, otherRotationDays: o.otherRotationDays, spikeSensitivity: o.spikeSensitivity, alertEmail: o.alertEmail, slackSet: !!o.slackWebhookEnc, ingestTokenSet: !!o.ingestTokenHash, plan: planOf(o), planUntil: o.planUntil, cancellable: !!o.whopMembershipId && planOf(o) !== "free", leakCheck: o.leakCheck, liveCheck: o.liveCheck, isAdmin: s.isAdmin });
});
export const PUT = handle(async (req: Request) => {
  const s = await session(); requireAdmin(s);
  const b = await body<Record<string, unknown>>(req);
  const data: Record<string, unknown> = {};
  if (typeof b.name === "string") { const n = b.name.trim().slice(0, 80); if (!n) throw new HttpError(400, "Give the workspace a name."); data.name = n; }
  if (typeof b.timezone === "string") { try { new Intl.DateTimeFormat("en-US", { timeZone: b.timezone }); data.timezone = b.timezone; } catch { throw new HttpError(400, "Unknown time zone."); } }
  for (const f of ["aiRotationDays", "otherRotationDays"]) if (f in b) { const n = Number(b[f]); if (![1, 7, 14, 30, 60, 90].includes(n)) throw new HttpError(400, "Policies are 1, 7, 14, 30, 60 or 90 days."); data[f] = n; }
  if ("spikeSensitivity" in b) { const n = Number(b.spikeSensitivity); if (!(n >= 2.5 && n <= 7)) throw new HttpError(400, "Sensitivity is between 2.5 and 7."); data.spikeSensitivity = n; }
  if ("alertEmail" in b) { const e = String(b.alertEmail ?? "").trim(); if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new HttpError(400, "That email address doesn't look right."); data.alertEmail = e || null; }
  if ("slackWebhook" in b) { const u = String(b.slackWebhook ?? "").trim(); if (u && !validSlackWebhook(u)) throw new HttpError(400, "Paste a Slack incoming webhook address (https://hooks.slack.com/services/...)."); data.slackWebhookEnc = u ? seal(u) : null; }
  if ("leakCheck" in b) data.leakCheck = !!b.leakCheck;
  if ("liveCheck" in b) { data.liveCheck = b.liveCheck === true; await audit(s.orgId, s.name || s.userId, "live_check_changed", { on: data.liveCheck }); }
  await db.org.update({ where: { id: s.orgId }, data });
  return json({ ok: true });
});
