import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./http";
import { FREE_KEY_LIMIT, isPaid } from "./plan";
import { containsSecret, NON_AI, PREFIXES, PROVIDERS } from "./core/detect";
import { HOSTS } from "./core/playbook";
import { daysBetween, flaggedDays, riskOf, type Risk } from "./core/risk";
import { effectiveCap, suggestedCap, type CapStatus } from "./core/caps";
import { audit } from "./audit";
import { inCorpus } from "./leak";

const DAY = 86_400_000;
export const daysBetweenDates = (a: string, b: Date) => daysBetween(new Date(a), b);
export const dayStr = (d: Date) => d.toISOString().slice(0, 10);
export const utcDay = (s: string) => { const d = new Date(s + "T00:00:00Z"); if (Number.isNaN(d.getTime()) || dayStr(d) !== s) throw new HttpError(400, `"${s}" is not a date (YYYY-MM-DD).`); return d; };

/** Everything that arrives from a browser goes through here. A value that looks like a live secret is refused outright. */
export function cleanText(v: unknown, max: number, field: string, required = false): string | null {
  if (v == null || v === "") { if (required) throw new HttpError(400, `${field} is required.`); return null; }
  if (typeof v !== "string") throw new HttpError(400, `${field} must be text.`);
  const s = v.trim();
  if (s.length > max) throw new HttpError(400, `${field} is too long.`);
  if (containsSecret(s)) throw new HttpError(400, `${field} looks like a real secret. KeyShift never accepts key values.`, "SECRET_REFUSED");
  return s;
}

export interface NewKey { provider: string; fingerprint: string; prefix?: string | null; last4: string; label?: string; host: string; ref: string; varName?: string | null; exposure?: string | null; context?: string; runtimeRef?: string | null; tool?: string | null; agentReadable?: boolean; fileMode?: string | null; gitTracked?: boolean | null; inHistory?: boolean; publicRepo?: boolean; commitSha?: string | null; committedAt?: Date | null; live?: "live" | "dead" }

export function parseNewKey(x: Record<string, unknown>): NewKey {
  const provider = cleanText(x.provider, 40, "Provider", true)!;
  if (!PROVIDERS[provider]) throw new HttpError(400, "Unknown provider.");
  const fingerprint = String(x.fingerprint ?? "");
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new HttpError(400, "A fingerprint is a SHA-256 hex string.");
  const prefix = x.prefix == null || x.prefix === "" ? null : String(x.prefix);
  if (prefix && !PREFIXES.includes(prefix)) throw new HttpError(400, "Only a known format prefix may be stored.");
  const last4 = String(x.last4 ?? "");
  if (!/^[\x21-\x7e]{4}$/.test(last4)) throw new HttpError(400, "last4 must be 4 visible characters.");
  const host = cleanText(x.host, 20, "Host", true)!;
  if (!HOSTS[host]) throw new HttpError(400, "Unknown host.");
  const varName = cleanText(x.varName, 120, "Variable name");
  if (varName && !/^[A-Za-z_$][A-Za-z0-9_$.\-]*$/.test(varName)) throw new HttpError(400, "That variable name has characters it can't have.");
  const live = x.live === "live" || x.live === "dead" ? x.live : undefined;
  const exposure = x.exposure == null ? null : String(x.exposure);
  if (exposure && exposure !== "public" && exposure !== "hardcoded") throw new HttpError(400, "Unknown exposure.");
  const context = x.context == null ? "runtime" : String(x.context);
  if (!["host_store", "runtime", "build", "ci", "local_dev"].includes(context)) throw new HttpError(400, "Unknown context.");
  const tool = cleanText(x.tool, 40, "Tool");
  if (tool && !/^[a-z0-9_-]+$/.test(tool)) throw new HttpError(400, "Unknown tool.");
  const fileMode = x.fileMode == null ? null : String(x.fileMode);
  if (fileMode && !/^0?[0-7]{3,4}$/.test(fileMode)) throw new HttpError(400, "A file mode looks like 0644.");
  const ref = cleanText(x.ref, 200, "Where it lives") || "default";
  return { live, provider, fingerprint, prefix, last4, label: cleanText(x.label, 120, "Label") ?? undefined, host, ref, varName, exposure, context, runtimeRef: cleanText(x.runtimeRef, 200, "Runtime") || ref, tool, agentReadable: x.agentReadable === true, fileMode, gitTracked: typeof x.gitTracked === "boolean" ? x.gitTracked : null };
}

const repo = (k: NewKey) => ({ inHistory: k.inHistory ?? false, publicRepo: k.publicRepo ?? false, commitSha: k.commitSha ?? null, committedAt: k.committedAt ?? null });
/** Adds keys (or new locations of known keys). Free workspaces stop at FREE_KEY_LIMIT keys. Returns ids of keys found in the known-leak list. */
export async function addKeys(orgId: string, items: NewKey[], ownerName?: string, actor?: string) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const result = await db.$transaction(async (tx) => {
    let count = await tx.key.count({ where: { orgId, status: "active" } });
    let added = 0, updated = 0;
    for (const k of items) {
      const existing = await tx.key.findUnique({ where: { orgId_fingerprint: { orgId, fingerprint: k.fingerprint } } });
      let keyId = existing?.id;
      if (!existing) {
        if (!isPaid(org) && count >= FREE_KEY_LIMIT) throw new HttpError(402, `The free plan tracks up to ${FREE_KEY_LIMIT} keys. Upgrade to Startup for unlimited keys.`, "UPGRADE");
        const isAI = !NON_AI.has(k.provider);
        const created = await tx.key.create({ data: {
          orgId, provider: k.provider, isAI, fingerprint: k.fingerprint, prefix: k.prefix, last4: k.last4,
          label: k.label || k.varName || PROVIDERS[k.provider], ownerName: ownerName || null,
          rotationDays: isAI ? org.aiRotationDays : org.otherRotationDays,
        } });
        keyId = created.id; count++; added++;
        await audit(orgId, actor ?? null, "key_added", { key: created.id, label: created.label, provider: k.provider, fingerprint: k.fingerprint, host: k.host }, tx);
      } else updated++;
      if (k.live) await tx.key.update({ where: { id: keyId! }, data: { liveStatus: k.live, liveCheckedAt: new Date() } });
      await tx.keyLocation.upsert({
        where: { keyId_host_ref_varName: { keyId: keyId!, host: k.host, ref: k.ref, varName: k.varName ?? "" } },
        update: { lastSeenAt: new Date(), exposure: k.exposure ?? null, context: k.context, runtimeRef: k.runtimeRef, tool: k.tool, agentReadable: k.agentReadable, fileMode: k.fileMode, gitTracked: k.gitTracked, ...repo(k) },
        create: { keyId: keyId!, host: k.host, ref: k.ref, varName: k.varName ?? "", exposure: k.exposure ?? null, context: k.context, runtimeRef: k.runtimeRef, tool: k.tool, agentReadable: k.agentReadable ?? false, fileMode: k.fileMode, gitTracked: k.gitTracked, ...repo(k) },
      });
    }
    return { added, updated };
  }, { timeout: 30_000, maxWait: 10_000 });
  let leakMatches: string[] = [];
  if (org.leakCheck) {
    const hits = await inCorpus([...new Set(items.map((i) => i.fingerprint))]);
    if (hits.size) leakMatches = (await db.key.findMany({ where: { orgId, fingerprint: { in: [...hits] } }, select: { id: true } })).map((k) => k.id);
  }
  return { ...result, leakMatches };
}

const withAll = { locations: true, spend: { orderBy: { day: "asc" as const }, where: { day: { gte: new Date(Date.now() - 45 * DAY) } } } } satisfies Prisma.KeyInclude;
type KeyFull = Prisma.KeyGetPayload<{ include: typeof withAll }>;

export interface KeyView {
  id: string; provider: string; providerName: string; isAI: boolean; label: string; prefix: string | null; last4: string; fingerprint: string;
  ownerName: string | null; createdAt: string; rotationDays: number; lastRotatedAt: string | null; status: string; playbook: Record<string, boolean>;
  cap: CapStatus; capUsd: number | null; capPeriod: string | null; capCheckedAt: string | null; capSource: string | null; suggestedCap: number | null; spendAsOf: string | null;
  locations: { id: string; host: string; ref: string; varName: string | null; exposure: string | null; lastSeenAt: string; context: string; runtimeRef: string | null; tool: string | null; agentReadable: boolean; fileMode: string | null; gitTracked: boolean | null; inHistory: boolean; publicRepo: boolean; commitSha: string | null; committedAt: string | null }[];
  openIncidents: number;
  hosts: string[]; public: boolean; hardcoded: boolean; committed: boolean; publicRepo: boolean; live: "live" | "dead" | null; liveCheckedAt: string | null; spend30: number; series: { day: string; usd: number }[]; activeSpike: boolean; risk: Risk;
}

export function view(k: KeyFull, sensitivity: number, now = new Date(), openIncidents = 0): KeyView {
  const series = k.spend.map((s) => ({ day: dayStr(s.day), usd: Number(s.usd) }));
  const flagged = flaggedDays(series, sensitivity);
  const recent = new Set([dayStr(now), dayStr(new Date(now.getTime() - DAY))]);
  const activeSpike = [...flagged].some((d) => recent.has(d));
  const hosts = [...new Set(k.locations.map((l) => l.host))];
  // A key its provider rejects opens nothing, so where it sits no longer exposes anything.
  const dead = k.liveStatus === "dead";
  const pub = !dead && k.locations.some((l) => l.exposure === "public"), hard = !dead && k.locations.some((l) => l.exposure === "hardcoded");
  const committed = !dead && k.locations.some((l) => l.gitTracked === true), publicRepo = !dead && k.locations.some((l) => l.publicRepo);
  const cutoff = dayStr(new Date(now.getTime() - 30 * DAY));
  const cap = effectiveCap({ capStatus: k.capStatus, capVerifiedAt: k.capVerifiedAt }, now);
  const worldReadable = k.locations.some((l) => !!l.fileMode && (parseInt(l.fileMode, 8) & 0o004) !== 0);
  return {
    id: k.id, provider: k.provider, providerName: PROVIDERS[k.provider] ?? k.provider, isAI: k.isAI, label: k.label, prefix: k.prefix, last4: k.last4, fingerprint: k.fingerprint,
    ownerName: k.ownerName, createdAt: k.createdAt.toISOString(), rotationDays: k.rotationDays, lastRotatedAt: k.lastRotatedAt ? dayStr(k.lastRotatedAt) : null, status: k.status,
    cap, capUsd: k.capUsd == null ? null : Number(k.capUsd), capPeriod: k.capPeriod, capCheckedAt: k.capVerifiedAt?.toISOString() ?? null, capSource: k.capSource,
    suggestedCap: suggestedCap(series.filter((s) => s.day > cutoff).map((s) => s.usd)), spendAsOf: series.length ? series[series.length - 1].day : null, openIncidents,
    playbook: (k.playbook ?? {}) as Record<string, boolean>,
    locations: k.locations.map((l) => ({ id: l.id, host: l.host, ref: l.ref, varName: l.varName || null, exposure: l.exposure, lastSeenAt: l.lastSeenAt.toISOString(), context: l.context, runtimeRef: l.runtimeRef, tool: l.tool, agentReadable: l.agentReadable, fileMode: l.fileMode, gitTracked: l.gitTracked, inHistory: l.inHistory, publicRepo: l.publicRepo, commitSha: l.commitSha, committedAt: l.committedAt?.toISOString() ?? null })),
    hosts, public: pub, hardcoded: hard, committed, publicRepo, live: k.liveStatus as "live" | "dead" | null, liveCheckedAt: k.liveCheckedAt?.toISOString() ?? null, spend30: series.filter((s) => s.day > cutoff).reduce((a, s) => a + s.usd, 0), series, activeSpike,
    risk: riskOf({ live: k.liveStatus as "live" | "dead" | null, lastRotatedAt: k.lastRotatedAt, rotationDays: k.rotationDays, isAI: k.isAI, cap, public: pub, hardcoded: hard, hostCount: hosts.length, activeSpike, agentReadable: k.locations.some((l) => l.agentReadable), worldReadable, gitTracked: committed, publicRepo, onlyInHistory: committed && k.locations.filter((l) => l.gitTracked === true).every((l) => l.inHistory) }, now),
  };
}

export async function listKeys(orgId: string) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const keys = await db.key.findMany({ where: { orgId, status: "active" }, include: withAll, orderBy: { createdAt: "asc" } });
  const open = await db.incidentKey.groupBy({ by: ["keyId"], where: { incident: { orgId, status: "open" }, state: "to_rotate" }, _count: true });
  const openBy = new Map(open.map((o) => [o.keyId, o._count]));
  return keys.map((k) => view(k, org.spikeSensitivity, new Date(), openBy.get(k.id) ?? 0)).sort((a, b) => b.risk.score - a.risk.score);
}

export async function getKey(orgId: string, id: string) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const k = await db.key.findFirst({ where: { id, orgId }, include: { ...withAll, spend: { orderBy: { day: "asc" }, where: { day: { gte: new Date(Date.now() - 90 * DAY) } } }, rotations: { orderBy: { createdAt: "desc" }, take: 30 } } });
  if (!k) throw new HttpError(404, "That key isn't in this workspace.");
  return { ...view(k, org.spikeSensitivity), rotations: k.rotations.map((r) => ({ id: r.id, method: r.method, by: r.rotatedBy, at: r.createdAt.toISOString(), newFingerprint: r.newFingerprint?.slice(0, 12) ?? null })) };
}

export async function updateKey(orgId: string, id: string, x: Record<string, unknown>, actor: string | null = null) {
  const k = await db.key.findFirst({ where: { id, orgId } });
  if (!k) throw new HttpError(404, "That key isn't in this workspace.");
  const data: Prisma.KeyUpdateInput = {};
  if ("label" in x) data.label = cleanText(x.label, 120, "Label", true)!;
  if ("ownerName" in x) data.ownerName = cleanText(x.ownerName, 80, "Owner");
  if ("rotationDays" in x) { const n = Number(x.rotationDays); if (![1, 7, 14, 30, 60, 90].includes(n)) throw new HttpError(400, "Rotation policy must be 1, 7, 14, 30, 60 or 90 days."); data.rotationDays = n; }
  if ("cap" in x) {
    const c = String(x.cap);
    if (!["declared", "none", "unknown"].includes(c)) throw new HttpError(400, "A cap can be declared, none or unknown here. Verified caps come from the runner.");
    data.capStatus = c; data.capSource = "manual"; data.capVerifiedAt = c === "declared" ? new Date() : null;
    if (c === "declared") {
      const usd = Number(x.capUsd); const period = String(x.capPeriod ?? "monthly");
      if (!(usd > 0 && usd < 10_000_000)) throw new HttpError(400, "Give the cap in dollars.");
      if (!["daily", "monthly", "total"].includes(period)) throw new HttpError(400, "A cap is daily, monthly or total.");
      data.capUsd = usd; data.capPeriod = period;
    } else { data.capUsd = null; data.capPeriod = null; }
  }
  if ("lastRotatedAt" in x) { const d = x.lastRotatedAt ? utcDay(String(x.lastRotatedAt)) : null; if (d && d.getTime() > Date.now() + DAY) throw new HttpError(400, "That date is in the future."); data.lastRotatedAt = d; }
  if ("playbook" in x && x.playbook && typeof x.playbook === "object") {
    const p: Record<string, boolean> = {};
    for (const [step, v] of Object.entries(x.playbook as Record<string, unknown>)) if (/^[a-z]{2,12}$/.test(step)) p[step] = !!v;
    data.playbook = p;
  }
  await db.key.update({ where: { id }, data });
  if ("rotationDays" in data) await audit(orgId, actor, "policy_changed", { key: id, label: k.label, from: k.rotationDays, to: data.rotationDays });
  if ("capStatus" in data) await audit(orgId, actor, "cap_changed", { key: id, label: k.label, status: data.capStatus, usd: data.capUsd ?? null, period: data.capPeriod ?? null });
}

/** A provider shows only the end of a key. Two tracked keys with the same ending are ambiguous, so neither matches. */
function byTail<K extends { provider: string; last4: string }>(keys: K[], provider: unknown, tail: unknown): K | undefined {
  if (typeof tail !== "string" || !/^[A-Za-z0-9_-]{3,4}$/.test(tail)) return undefined;
  const m = keys.filter((k) => k.provider === provider && k.last4.endsWith(tail));
  return m.length === 1 ? m[0] : undefined;
}
/** Caps read by the customer's runner from the provider: verified, with the time of the check. */
export async function setVerifiedCaps(orgId: string, caps: { key?: string; fingerprint?: string; cap_usd?: unknown; period?: unknown; provider?: unknown; tail?: unknown }[]) {
  const keys = await db.key.findMany({ where: { orgId }, select: { id: true, fingerprint: true, label: true, provider: true, last4: true } });
  let saved = 0;
  for (const c of caps.slice(0, 500)) {
    const k = keys.find((x) => x.fingerprint === c.fingerprint || x.label.toLowerCase() === String(c.key ?? "").toLowerCase()) ?? byTail(keys, c.provider, c.tail);
    const usd = Number(c.cap_usd), period = String(c.period ?? "monthly");
    if (!k || !(usd >= 0) || !["daily", "monthly", "total"].includes(period)) continue;
    await db.key.update({ where: { id: k.id }, data: usd === 0 ? { capStatus: "none", capUsd: null, capPeriod: null, capVerifiedAt: new Date(), capSource: "runner" } : { capStatus: "verified", capUsd: usd, capPeriod: period, capVerifiedAt: new Date(), capSource: "runner" } });
    await audit(orgId, "runner", "cap_changed", { key: k.id, label: k.label, status: usd === 0 ? "none" : "verified", usd, period });
    saved++;
  }
  return saved;
}

export async function markRotated(orgId: string, ids: string[], by: string, method: string, newFingerprint?: string | null, tail?: { last4?: unknown; prefix?: unknown }) {
  const last4 = typeof tail?.last4 === "string" && /^[\x21-\x7e]{4}$/.test(tail.last4) ? tail.last4 : null;
  const prefix = typeof tail?.prefix === "string" && PREFIXES.includes(tail.prefix) ? tail.prefix : null;
  if (newFingerprint && !/^[a-f0-9]{64}$/.test(newFingerprint)) throw new HttpError(400, "A fingerprint is a SHA-256 hex string.");
  if (newFingerprint && (await db.key.count({ where: { orgId, id: { in: ids }, fingerprint: newFingerprint } }))) throw new HttpError(409, "That is the same key as before. Make a new one at the provider, then paste it here.");
  const keys = await db.key.findMany({ where: { id: { in: ids }, orgId } });
  if (keys.length !== ids.length) throw new HttpError(404, "One of those keys isn't in this workspace.");
  const today = utcDay(dayStr(new Date()));
  await db.$transaction(async (tx) => {
    for (const k of keys) {
      if (newFingerprint && ids.length === 1) {
        const clash = await tx.key.findUnique({ where: { orgId_fingerprint: { orgId, fingerprint: newFingerprint } } });
        if (clash && clash.id !== k.id) throw new HttpError(409, "That new key is already tracked as another key.");
      }
      await tx.rotation.create({ data: { keyId: k.id, rotatedBy: by, method, oldFingerprint: k.fingerprint, newFingerprint: ids.length === 1 ? newFingerprint ?? null : null } });
      await tx.key.update({ where: { id: k.id }, data: { lastRotatedAt: today, playbook: {}, liveStatus: null, liveCheckedAt: null, ...(newFingerprint && ids.length === 1 ? { fingerprint: newFingerprint, ...(last4 ? { last4, prefix } : {}) } : {}) } });
      // The value sitting in a repo is the old one: it no longer opens anything, so it stops counting against this key.
      await tx.keyLocation.deleteMany({ where: { keyId: k.id, host: "github", gitTracked: true } });
      await tx.alert.updateMany({ where: { orgId, keyId: k.id, kind: { in: ["rotation_due", "exposure"] }, ackedAt: null }, data: { ackedAt: new Date() } });
      await audit(orgId, by, "rotated", { key: k.id, label: k.label, method, old: k.fingerprint, new: newFingerprint && ids.length === 1 ? newFingerprint : null }, tx);
    }
  });
}

export async function removeKey(orgId: string, id: string, actor: string | null = null) {
  const k = await db.key.findFirst({ where: { id, orgId } });
  if (!k) throw new HttpError(404, "That key isn't in this workspace.");
  const fromRepo = await db.keyLocation.count({ where: { keyId: id, host: "github", gitTracked: true } });
  await db.key.delete({ where: { id } });
  if (fromRepo) await db.ignoredKey.upsert({ where: { orgId_fingerprint: { orgId, fingerprint: k.fingerprint } }, update: {}, create: { orgId, fingerprint: k.fingerprint } }); // the next repo scan must not bring it back
  await audit(orgId, actor, "key_removed", { key: id, label: k.label, fingerprint: k.fingerprint });
}

export async function removeLocation(orgId: string, keyId: string, locId: string) {
  const r = await db.keyLocation.deleteMany({ where: { id: locId, keyId, key: { orgId } } });
  if (!r.count) throw new HttpError(404, "That location isn't on this key.");
}

/** Daily spend rows (manual, csv or runner). Paid feature; amounts only. */
export async function addSpend(orgId: string, rows: { keyId?: string; fingerprint?: string; label?: string; provider?: string; tail?: string; day: string; usd: unknown }[], source: "manual" | "csv" | "runner") {
  if (rows.length > 5000) throw new HttpError(413, "Send at most 5,000 rows at a time.");
  const keys = await db.key.findMany({ where: { orgId }, select: { id: true, fingerprint: true, label: true, provider: true, last4: true } });
  const byId = new Map(keys.map((k) => [k.id, k.id])), byFp = new Map(keys.map((k) => [k.fingerprint, k.id])), byLabel = new Map(keys.map((k) => [k.label.toLowerCase(), k.id]));
  let saved = 0; const unmatched = new Set<string>();
  for (const r of rows) {
    const keyId = (r.keyId && byId.get(r.keyId)) || (r.fingerprint && byFp.get(r.fingerprint)) || (r.label && byLabel.get(r.label.toLowerCase())) || byTail(keys, r.provider, r.tail)?.id;
    if (!keyId) { unmatched.add(String(r.label ?? (r.tail ? `${PROVIDERS[r.provider ?? ""] ?? r.provider} …${r.tail}` : undefined) ?? r.fingerprint?.slice(0, 12) ?? r.keyId ?? "?").slice(0, 60)); continue; }
    const usd = Number(r.usd);
    if (!Number.isFinite(usd) || usd < 0 || usd > 10_000_000) throw new HttpError(400, `"${String(r.usd).slice(0, 20)}" is not a dollar amount.`);
    const day = utcDay(String(r.day));
    if (day.getTime() > Date.now() + DAY) throw new HttpError(400, "Spend can't be in the future.");
    await db.spendDaily.upsert({ where: { keyId_day: { keyId, day } }, update: { usd, source }, create: { keyId, day, usd, source } });
    saved++;
  }
  return { saved, unmatched: [...unmatched] };
}

/** "YYYY-MM-DD,amount" lines (a header line and $ signs are fine). */
export function parseCsv(text: string) {
  const rows: { day: string; usd: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const [d, a] = line.split(/[,;\t]/).map((s) => s.trim().replace(/^"|"$/g, ""));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { if (rows.length === 0) continue; throw new HttpError(400, `Line "${line.slice(0, 40)}" isn't YYYY-MM-DD,amount.`); }
    rows.push({ day: d, usd: (a ?? "").replace(/[$,\s]/g, "") });
  }
  return rows;
}
