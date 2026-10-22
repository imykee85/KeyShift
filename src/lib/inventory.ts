import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./http";
import { FREE_KEY_LIMIT, isPaid } from "./plan";
import { containsSecret, NON_AI, PREFIXES, PROVIDERS } from "./core/detect";
import { HOSTS } from "./core/playbook";
import { flaggedDays, riskOf, type Risk } from "./core/risk";

const DAY = 86_400_000;
export const dayStr = (d: Date) => d.toISOString().slice(0, 10);
export const utcDay = (s: string) => { const d = new Date(s + "T00:00:00Z"); if (Number.isNaN(d.getTime()) || dayStr(d) !== s) throw new HttpError(400, `"${s}" is not a date (YYYY-MM-DD).`); return d; };

/** Everything that arrives from a browser goes through here. A value that looks like a live secret is refused outright. */
function cleanText(v: unknown, max: number, field: string, required = false): string | null {
  if (v == null || v === "") { if (required) throw new HttpError(400, `${field} is required.`); return null; }
  if (typeof v !== "string") throw new HttpError(400, `${field} must be text.`);
  const s = v.trim();
  if (s.length > max) throw new HttpError(400, `${field} is too long.`);
  if (containsSecret(s)) throw new HttpError(400, `${field} looks like a real secret. Keyshift never accepts key values.`, "SECRET_REFUSED");
  return s;
}

export interface NewKey { provider: string; fingerprint: string; prefix?: string | null; last4: string; label?: string; host: string; ref: string; varName?: string | null; exposure?: string | null }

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
  const exposure = x.exposure == null ? null : String(x.exposure);
  if (exposure && exposure !== "public" && exposure !== "hardcoded") throw new HttpError(400, "Unknown exposure.");
  return { provider, fingerprint, prefix, last4, label: cleanText(x.label, 120, "Label") ?? undefined, host, ref: cleanText(x.ref, 200, "Where it lives") || "default", varName, exposure };
}

/** Adds keys (or new locations of known keys). Free workspaces stop at FREE_KEY_LIMIT keys. */
export async function addKeys(orgId: string, items: NewKey[], ownerName?: string) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  return db.$transaction(async (tx) => {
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
      } else updated++;
      await tx.keyLocation.upsert({
        where: { keyId_host_ref_varName: { keyId: keyId!, host: k.host, ref: k.ref, varName: k.varName ?? "" } },
        update: { lastSeenAt: new Date(), exposure: k.exposure ?? null },
        create: { keyId: keyId!, host: k.host, ref: k.ref, varName: k.varName ?? "", exposure: k.exposure ?? null },
      });
    }
    return { added, updated };
  });
}

const withAll = { locations: true, spend: { orderBy: { day: "asc" as const }, where: { day: { gte: new Date(Date.now() - 45 * DAY) } } } } satisfies Prisma.KeyInclude;
type KeyFull = Prisma.KeyGetPayload<{ include: typeof withAll }>;

export interface KeyView {
  id: string; provider: string; providerName: string; isAI: boolean; label: string; prefix: string | null; last4: string; fingerprint: string;
  ownerName: string | null; rotationDays: number; lastRotatedAt: string | null; spendCapSet: boolean; status: string; playbook: Record<string, boolean>;
  locations: { id: string; host: string; ref: string; varName: string | null; exposure: string | null; lastSeenAt: string }[];
  hosts: string[]; public: boolean; hardcoded: boolean; spend30: number; series: { day: string; usd: number }[]; activeSpike: boolean; risk: Risk;
}

export function view(k: KeyFull, sensitivity: number, now = new Date()): KeyView {
  const series = k.spend.map((s) => ({ day: dayStr(s.day), usd: Number(s.usd) }));
  const flagged = flaggedDays(series, sensitivity);
  const recent = new Set([dayStr(now), dayStr(new Date(now.getTime() - DAY))]);
  const activeSpike = [...flagged].some((d) => recent.has(d));
  const hosts = [...new Set(k.locations.map((l) => l.host))];
  const pub = k.locations.some((l) => l.exposure === "public"), hard = k.locations.some((l) => l.exposure === "hardcoded");
  const cutoff = dayStr(new Date(now.getTime() - 30 * DAY));
  return {
    id: k.id, provider: k.provider, providerName: PROVIDERS[k.provider] ?? k.provider, isAI: k.isAI, label: k.label, prefix: k.prefix, last4: k.last4, fingerprint: k.fingerprint,
    ownerName: k.ownerName, rotationDays: k.rotationDays, lastRotatedAt: k.lastRotatedAt ? dayStr(k.lastRotatedAt) : null, spendCapSet: k.spendCapSet, status: k.status,
    playbook: (k.playbook ?? {}) as Record<string, boolean>,
    locations: k.locations.map((l) => ({ id: l.id, host: l.host, ref: l.ref, varName: l.varName || null, exposure: l.exposure, lastSeenAt: l.lastSeenAt.toISOString() })),
    hosts, public: pub, hardcoded: hard, spend30: series.filter((s) => s.day > cutoff).reduce((a, s) => a + s.usd, 0), series, activeSpike,
    risk: riskOf({ lastRotatedAt: k.lastRotatedAt, rotationDays: k.rotationDays, isAI: k.isAI, spendCapSet: k.spendCapSet, public: pub, hardcoded: hard, hostCount: hosts.length, activeSpike }, now),
  };
}

export async function listKeys(orgId: string) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const keys = await db.key.findMany({ where: { orgId, status: "active" }, include: withAll, orderBy: { createdAt: "asc" } });
  return keys.map((k) => view(k, org.spikeSensitivity)).sort((a, b) => b.risk.score - a.risk.score);
}

export async function getKey(orgId: string, id: string) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const k = await db.key.findFirst({ where: { id, orgId }, include: { ...withAll, spend: { orderBy: { day: "asc" }, where: { day: { gte: new Date(Date.now() - 90 * DAY) } } }, rotations: { orderBy: { createdAt: "desc" }, take: 30 } } });
  if (!k) throw new HttpError(404, "That key isn't in this workspace.");
  return { ...view(k, org.spikeSensitivity), rotations: k.rotations.map((r) => ({ id: r.id, method: r.method, by: r.rotatedBy, at: r.createdAt.toISOString(), newFingerprint: r.newFingerprint?.slice(0, 12) ?? null })) };
}

export async function updateKey(orgId: string, id: string, x: Record<string, unknown>) {
  const k = await db.key.findFirst({ where: { id, orgId } });
  if (!k) throw new HttpError(404, "That key isn't in this workspace.");
  const data: Prisma.KeyUpdateInput = {};
  if ("label" in x) data.label = cleanText(x.label, 120, "Label", true)!;
  if ("ownerName" in x) data.ownerName = cleanText(x.ownerName, 80, "Owner");
  if ("rotationDays" in x) { const n = Number(x.rotationDays); if (![1, 7, 14, 30, 60, 90].includes(n)) throw new HttpError(400, "Rotation policy must be 1, 7, 14, 30, 60 or 90 days."); data.rotationDays = n; }
  if ("spendCapSet" in x) data.spendCapSet = !!x.spendCapSet;
  if ("lastRotatedAt" in x) { const d = x.lastRotatedAt ? utcDay(String(x.lastRotatedAt)) : null; if (d && d.getTime() > Date.now() + DAY) throw new HttpError(400, "That date is in the future."); data.lastRotatedAt = d; }
  if ("playbook" in x && x.playbook && typeof x.playbook === "object") {
    const p: Record<string, boolean> = {};
    for (const [step, v] of Object.entries(x.playbook as Record<string, unknown>)) if (/^[a-z]{2,12}$/.test(step)) p[step] = !!v;
    data.playbook = p;
  }
  await db.key.update({ where: { id }, data });
}

export async function markRotated(orgId: string, ids: string[], by: string, method: string, newFingerprint?: string | null) {
  if (newFingerprint && !/^[a-f0-9]{64}$/.test(newFingerprint)) throw new HttpError(400, "A fingerprint is a SHA-256 hex string.");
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
      await tx.key.update({ where: { id: k.id }, data: { lastRotatedAt: today, playbook: {}, ...(newFingerprint && ids.length === 1 ? { fingerprint: newFingerprint } : {}) } });
      await tx.alert.updateMany({ where: { orgId, keyId: k.id, kind: { in: ["rotation_due", "exposure"] }, ackedAt: null }, data: { ackedAt: new Date() } });
    }
  });
}

export async function removeKey(orgId: string, id: string) {
  const r = await db.key.deleteMany({ where: { id, orgId } });
  if (!r.count) throw new HttpError(404, "That key isn't in this workspace.");
}

export async function removeLocation(orgId: string, keyId: string, locId: string) {
  const r = await db.keyLocation.deleteMany({ where: { id: locId, keyId, key: { orgId } } });
  if (!r.count) throw new HttpError(404, "That location isn't on this key.");
}

/** Daily spend rows (manual, csv or runner). Paid feature; amounts only. */
export async function addSpend(orgId: string, rows: { keyId?: string; fingerprint?: string; label?: string; day: string; usd: unknown }[], source: "manual" | "csv" | "runner") {
  if (rows.length > 5000) throw new HttpError(413, "Send at most 5,000 rows at a time.");
  const keys = await db.key.findMany({ where: { orgId }, select: { id: true, fingerprint: true, label: true } });
  const byId = new Map(keys.map((k) => [k.id, k.id])), byFp = new Map(keys.map((k) => [k.fingerprint, k.id])), byLabel = new Map(keys.map((k) => [k.label.toLowerCase(), k.id]));
  let saved = 0; const unmatched = new Set<string>();
  for (const r of rows) {
    const keyId = (r.keyId && byId.get(r.keyId)) || (r.fingerprint && byFp.get(r.fingerprint)) || (r.label && byLabel.get(r.label.toLowerCase()));
    if (!keyId) { unmatched.add(String(r.label ?? r.fingerprint?.slice(0, 12) ?? r.keyId ?? "?").slice(0, 60)); continue; }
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
