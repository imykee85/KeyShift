// Addendum B 3: the known-leak list. Hashes only; a lookup by the client sends just the first 5 hex characters of SHA-256(key).
import { randomBytes } from "node:crypto";
import { db } from "./db";

export const PREFIX_RE = /^[0-9a-f]{5}$/;

/** Every stored suffix for a prefix, plus random decoys so the size of the answer says nothing about the bucket. */
export async function range(prefix: string) {
  const rows = await db.leakEntry.findMany({ where: { hashPrefix: prefix }, select: { hashSuffix: true } });
  const decoys = Array.from({ length: 20 + randomBytes(1)[0] % 40 }, () => randomBytes(30).toString("hex").slice(0, 59));
  return [...rows.map((r) => r.hashSuffix), ...decoys].sort();
}

export async function inCorpus(fingerprints: string[]): Promise<Set<string>> {
  if (!fingerprints.length) return new Set();
  const rows = await db.leakEntry.findMany({ where: { OR: fingerprints.map((f) => ({ hashPrefix: f.slice(0, 5), hashSuffix: f.slice(5) })) } });
  return new Set(rows.map((r) => r.hashPrefix + r.hashSuffix));
}

/** Opt-in, per key: add the hash of a value the owner declared exposed. Withdrawn by contributeHash(..., false). */
export async function contributeHash(fingerprint: string, keyId: string, on: boolean) {
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) return;
  const id = { hashPrefix: fingerprint.slice(0, 5), hashSuffix: fingerprint.slice(5) };
  if (on) await db.leakEntry.upsert({ where: { hashPrefix_hashSuffix: id }, update: {}, create: { ...id, sourceClass: "user_reported", contributorKeyId: keyId } });
  else await db.leakEntry.deleteMany({ where: { ...id, sourceClass: "user_reported", contributorKeyId: keyId } });
}
