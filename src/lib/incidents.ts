// Addendum A: declare an incident against a compromised source, work its checklist, close it.
import { db } from "./db";
import { HttpError } from "./http";
import { audit } from "./audit";
import { contributeHash } from "./leak";
import { notifyOrg } from "./notify-org";
import { markRotated, cleanText, dayStr } from "./inventory";
import { flaggedDays } from "./core/risk";
import { HOSTS } from "./core/playbook";
import { PROVIDERS } from "./core/detect";
import { blastRadius, evidenceFor, needsCleanBuild, prioritise, rankOf, SOURCE_KINDS, statusUpdate, type Evidence, type SourceKind } from "./core/incident";

const appUrl = () => process.env.NEXT_PUBLIC_APP_URL || "https://usekeyshift.dev";
const HOST_LABELS = Object.fromEntries(Object.entries(HOSTS).map(([id, h]) => [id, h.label]));

export interface DeclareInput { kind?: unknown; name?: unknown; version?: unknown; windowStart?: unknown; windowEnd?: unknown; statementUrl?: unknown; vendorConfirmed?: unknown; runtimes?: unknown; keyIds?: unknown; notes?: unknown }

function date(v: unknown, field: string): Date | null {
  if (v == null || v === "") return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${field} is not a date.`);
  return d;
}

/** All runtimes known in the workspace (from key locations), for the "where does it run?" question. */
export async function knownRuntimes(orgId: string) {
  const rows = await db.keyLocation.findMany({ where: { key: { orgId }, runtimeRef: { not: null } }, select: { runtimeRef: true }, distinct: ["runtimeRef"] });
  return rows.map((r) => r.runtimeRef!).sort();
}

export async function declareIncident(orgId: string, actor: string, x: DeclareInput) {
  const kind = String(x.kind ?? "") as SourceKind;
  if (!SOURCE_KINDS.some((k) => k.id === kind)) throw new HttpError(400, "Choose what was affected.");
  const name = cleanText(x.name, 120, "Name", true)!;
  const windowStart = date(x.windowStart, "Start"), windowEnd = date(x.windowEnd, "End");
  if (windowStart && windowEnd && windowEnd < windowStart) throw new HttpError(400, "The window ends before it starts.");
  let statementUrl: string | null = null;
  if (x.statementUrl) { try { const u = new URL(String(x.statementUrl)); if (!/^https?:$/.test(u.protocol)) throw 0; statementUrl = u.toString().slice(0, 500); } catch { throw new HttpError(400, "The statement link must be an http(s) address."); } }
  const verification = statementUrl && x.vendorConfirmed === true ? "vendor_confirmed" : "unverified";

  const component = await db.component.upsert({ where: { orgId_kind_name: { orgId, kind, name } }, update: { version: cleanText(x.version, 60, "Version") ?? undefined }, create: { orgId, kind, name, version: cleanText(x.version, 60, "Version") } });
  let runtimes: string[] = [];
  if (kind !== "host" && kind !== "vendor") {
    const all = await knownRuntimes(orgId);
    if (x.runtimes === "all") runtimes = all;
    else if (Array.isArray(x.runtimes)) runtimes = x.runtimes.map(String).filter((r) => all.includes(r));
    else runtimes = (await db.componentRuntime.findMany({ where: { componentId: component.id } })).map((r) => r.runtimeRef);
    if (!runtimes.length) throw new HttpError(409, `Where does ${name} run?`, "NEEDS_RUNTIMES");
    await db.componentRuntime.deleteMany({ where: { componentId: component.id } });
    await db.componentRuntime.createMany({ data: runtimes.map((runtimeRef) => ({ componentId: component.id, runtimeRef })) });
  }

  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const keys = await db.key.findMany({ where: { orgId, status: "active" }, include: { locations: true, rotations: { select: { createdAt: true } }, spend: { orderBy: { day: "asc" }, where: { day: { gte: new Date(Date.now() - 120 * 86_400_000) } } } } });
  const vendorKeyIds = kind === "vendor" && Array.isArray(x.keyIds) ? x.keyIds.map(String).filter((id) => keys.some((k) => k.id === id)) : null;
  const radius = blastRadius({
    kind, name, hostLabels: HOST_LABELS, runtimes, vendorKeyIds,
    locations: keys.flatMap((k) => k.locations.map((l) => ({ keyId: k.id, host: l.host, runtimeRef: l.runtimeRef, exposure: l.exposure }))),
    keys: keys.map((k) => ({ id: k.id, provider: k.provider, providerName: PROVIDERS[k.provider] ?? k.provider, isAI: k.isAI, createdAt: k.createdAt, spend30: 0, hostCount: 0, publicOrHard: false })),
  });
  const cutoff = dayStr(new Date(Date.now() - 30 * 86_400_000));
  const rows = keys.filter((k) => radius.has(k.id)).map((k) => {
    const series = k.spend.map((s) => ({ day: dayStr(s.day), usd: Number(s.usd) }));
    const evidence = evidenceFor({ createdAt: k.createdAt, rotations: k.rotations.map((r) => r.createdAt), windowStart, windowEnd, spikeDays: [...flaggedDays(series, org.spikeSensitivity)] });
    const publicOrHard = k.locations.some((l) => l.exposure === "public" || l.exposure === "hardcoded");
    return { key: k, evidence, rank: rankOf(evidence, { publicOrHard, isAI: k.isAI }), spend30: series.filter((s) => s.day > cutoff).reduce((a, s) => a + s.usd, 0), hostCount: new Set(k.locations.map((l) => l.host)).size };
  });
  const ordered = prioritise(rows);
  const incident = await db.$transaction(async (tx) => {
    const inc = await tx.incident.create({ data: { orgId, componentId: component.id, sourceKind: kind, sourceName: name, windowStart, windowEnd, statementUrl, verification, notes: cleanText(x.notes, 1000, "Notes"), openedBy: actor } });
    await tx.incidentKey.createMany({ data: ordered.map((r, i) => ({ incidentId: inc.id, keyId: r.key.id, evidence: r.evidence, priority: i + 1, fingerprintAtOpen: r.key.fingerprint, state: r.evidence === "not_affected" || r.evidence === "rotated_before" ? "not_affected" : "to_rotate" })) });
    await audit(orgId, actor, "incident_opened", { incident: inc.id, source: `${kind}:${name}`, keys: ordered.length, verification }, tx);
    return inc;
  });
  const affected = ordered.filter((r) => r.evidence !== "not_affected" && r.evidence !== "rotated_before").length;
  await notifyOrg(orgId, `🟠 Incident declared: ${name} (${SOURCE_KINDS.find((k) => k.id === kind)!.label.toLowerCase()}, ${verification === "vendor_confirmed" ? "vendor-confirmed" : "unverified report"}). ${affected} key${affected === 1 ? "" : "s"} in the blast radius.\n<${appUrl()}/app/incident/${incident.id}|Open the checklist>`, `KeyShift: incident declared (${name})`);
  return { id: incident.id };
}

export async function listIncidents(orgId: string) {
  const list = await db.incident.findMany({ where: { orgId }, orderBy: [{ status: "desc" }, { createdAt: "desc" }], take: 50, include: { keys: { select: { state: true } } } });
  return list.map((i) => ({ id: i.id, sourceKind: i.sourceKind, sourceName: i.sourceName, status: i.status, verification: i.verification, createdAt: i.createdAt, total: i.keys.filter((k) => k.state !== "not_affected").length, done: i.keys.filter((k) => k.state === "rotated" || k.state === "accepted_risk").length }));
}

export async function getIncident(orgId: string, id: string) {
  const i = await db.incident.findFirst({ where: { id, orgId }, include: { keys: { orderBy: { priority: "asc" }, include: { key: { include: { locations: true } } } }, component: { include: { runtimes: true } } } });
  if (!i) throw new HttpError(404, "That incident isn't in this workspace.");
  const hostMatch = (h: string) => i.sourceKind === "host" && (h.toLowerCase() === i.sourceName.toLowerCase() || (HOST_LABELS[h] ?? "").toLowerCase() === i.sourceName.toLowerCase());
  const rows = i.keys.map((r) => ({
    keyId: r.keyId, fingerprint: r.key.fingerprint, label: r.key.label, provider: PROVIDERS[r.key.provider] ?? r.key.provider, isAI: r.key.isAI, prefix: r.key.prefix, last4: r.key.last4,
    evidence: r.evidence as Evidence, state: r.state, priority: r.priority, revokedConfirmed: r.revokedConfirmed, reason: r.reason, contributed: r.contributed, rotatedAt: r.rotatedAt,
    // Host incidents: the key's other hosts need updating before revoking. Other sources: list hosts only when the key lives on several.
    otherHosts: (() => { const hs = [...new Set(r.key.locations.map((l) => l.host))]; return (i.sourceKind === "host" ? hs.filter((h) => !hostMatch(h)) : hs.length > 1 ? hs : []).map((h) => HOST_LABELS[h] ?? h); })(),
    exposed: r.key.locations.some((l) => l.exposure === "public" || l.exposure === "hardcoded"),
  }));
  const counted = rows.filter((r) => r.state !== "not_affected");
  const status = statusUpdate({ date: new Date(), sourceName: i.sourceName, sourceKind: i.sourceKind as SourceKind, verification: i.verification, statementUrl: i.statementUrl, windowStart: i.windowStart, windowEnd: i.windowEnd, rotated: counted.filter((r) => r.state === "rotated" || r.state === "accepted_risk").length, total: counted.length, abuse: rows.filter((r) => r.evidence === "abuse_signal").length, remaining: counted.filter((r) => r.state === "to_rotate").map((r) => r.label), nextUpdate: i.nextUpdate });
  return {
    id: i.id, sourceKind: i.sourceKind, sourceName: i.sourceName, version: i.component?.version ?? null, runtimes: i.component?.runtimes.map((r) => r.runtimeRef) ?? [],
    windowStart: i.windowStart, windowEnd: i.windowEnd, statementUrl: i.statementUrl, verification: i.verification, notes: i.notes, nextUpdate: i.nextUpdate,
    cleanBuild: i.cleanBuild, cleanOverride: i.cleanOverride, needsCleanBuild: needsCleanBuild(i.sourceKind as SourceKind), status: i.status, createdAt: i.createdAt, closedAt: i.closedAt,
    rows, statusText: status, canClose: rows.every((r) => r.state !== "to_rotate"),
  };
}

export async function updateIncident(orgId: string, id: string, actor: string, x: Record<string, unknown>) {
  const i = await db.incident.findFirst({ where: { id, orgId }, include: { keys: true } });
  if (!i) throw new HttpError(404, "That incident isn't in this workspace.");
  if (i.status === "closed" && x.reopen !== true) throw new HttpError(409, "This incident is closed.");
  if (x.reopen === true) { await db.incident.update({ where: { id }, data: { status: "open", closedAt: null } }); return; }
  const data: Record<string, unknown> = {};
  if ("nextUpdate" in x) data.nextUpdate = cleanText(x.nextUpdate, 120, "Next update");
  if ("notes" in x) data.notes = cleanText(x.notes, 1000, "Notes");
  if ("cleanBuild" in x) data.cleanBuild = !!x.cleanBuild;
  if ("cleanOverride" in x) data.cleanOverride = !!x.cleanOverride;
  if (Object.keys(data).length) await db.incident.update({ where: { id }, data });
  const fresh = { ...i, ...data } as typeof i;

  const acts = Array.isArray(x.keys) ? (x.keys as Record<string, unknown>[]).slice(0, 200) : [];
  const rotateIds: string[] = [];
  for (const a of acts) {
    const row = i.keys.find((k) => k.keyId === a.keyId);
    if (!row) throw new HttpError(404, "That key isn't part of this incident.");
    const where = { incidentId_keyId: { incidentId: id, keyId: row.keyId } };
    switch (a.action) {
      case "rotate":
        if (needsCleanBuild(i.sourceKind as SourceKind) && !fresh.cleanBuild && !fresh.cleanOverride) throw new HttpError(409, "Rebuild clean and redeploy first, then rotate. Tick \"Clean build deployed\" (or \"I already did this\").", "CLEAN_BUILD_FIRST");
        rotateIds.push(row.keyId); break;
      case "confirm_revoked": await db.incidentKey.update({ where, data: { revokedConfirmed: true, state: "rotated", rotatedAt: new Date() } }); break;
      case "accept": { const reason = cleanText(a.reason, 200, "Reason", true); await db.incidentKey.update({ where, data: { state: "accepted_risk", reason } }); break; }
      case "reopen": await db.incidentKey.update({ where, data: { state: "to_rotate", reason: null } }); break;
      case "contribute": case "withdraw":
        await contributeHash(row.fingerprintAtOpen, row.keyId, a.action === "contribute");
        await db.incidentKey.update({ where, data: { contributed: a.action === "contribute" } }); break;
      default: throw new HttpError(400, "Unknown action.");
    }
  }
  if (rotateIds.length) {
    const newFp = rotateIds.length === 1 && typeof acts[0]?.newFingerprint === "string" ? (acts[0].newFingerprint as string) : null;
    await markRotated(orgId, rotateIds, actor, "incident", newFp);
    await db.incidentKey.updateMany({ where: { incidentId: id, keyId: { in: rotateIds } }, data: { state: "rotated", rotatedAt: new Date(), ...(newFp ? { newFingerprint: newFp } : {}) } });
  }
  if (x.close === true) {
    const rows = await db.incidentKey.findMany({ where: { incidentId: id } });
    if (rows.some((r) => r.state === "to_rotate")) throw new HttpError(409, "Every key must be rotated, not affected or accepted as a risk before closing.");
    await db.$transaction(async (tx) => {
      await tx.incident.update({ where: { id }, data: { status: "closed", closedAt: new Date() } });
      await audit(orgId, actor, "incident_closed", { incident: id, source: `${i.sourceKind}:${i.sourceName}`, rotated: rows.filter((r) => r.state === "rotated").length, accepted: rows.filter((r) => r.state === "accepted_risk").length }, tx);
    });
    await notifyOrg(orgId, `✅ Incident closed: ${i.sourceName}. ${rows.filter((r) => r.state === "rotated").length} rotated, ${rows.filter((r) => r.state === "accepted_risk").length} accepted as a risk.`, `KeyShift: incident closed (${i.sourceName})`);
  }
}

/** A key found in the known-leak list opens (or joins) a pre-filled incident. */
export async function openFromLeakMatch(orgId: string, actor: string, keyIds: string[]) {
  if (!keyIds.length) return null;
  const existing = await db.incident.findFirst({ where: { orgId, status: "open", sourceKind: "vendor", sourceName: "Known-leak list match" } });
  if (existing) {
    const keys = await db.key.findMany({ where: { id: { in: keyIds }, orgId } });
    const max = await db.incidentKey.count({ where: { incidentId: existing.id } });
    await db.incidentKey.createMany({ data: keys.map((k, i) => ({ incidentId: existing.id, keyId: k.id, evidence: "exposed", priority: max + i + 1, fingerprintAtOpen: k.fingerprint })), skipDuplicates: true });
    return existing.id;
  }
  return (await declareIncident(orgId, actor, { kind: "vendor", name: "Known-leak list match", keyIds, notes: "Opened automatically: these keys' fingerprints are in KeyShift's list of publicly exposed keys." })).id;
}
