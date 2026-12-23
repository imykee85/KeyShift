// Addendum B 6.1: an append-only, hash-chained audit log per workspace. Subjects hold ids, labels, fingerprints and dates only.
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db";

type Tx = Prisma.TransactionClient;
export type AuditKind = "key_added" | "rotated" | "policy_changed" | "cap_changed" | "incident_opened" | "incident_closed" | "export_generated" | "key_removed" | "live_check_changed" | "agent_connected" | "agent_removed" | "repo_watched" | "repo_unwatched";

function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v as object).sort().map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k])).join(",") + "}";
}
export function eventHash(prevHash: string, e: { orgId: string; actor: string | null; kind: string; subject: unknown; createdAt: Date }) {
  return createHash("sha256").update(prevHash + canonical({ org_id: e.orgId, actor: e.actor, kind: e.kind, subject: e.subject, created_at: e.createdAt.toISOString(), prev_hash: prevHash })).digest("hex");
}

/** Appends one event. Serialised per workspace with an advisory lock so two events never share a predecessor. */
export async function audit(orgId: string, actor: string | null, kind: AuditKind, subject: Record<string, unknown>, tx?: Tx) {
  const run = async (t: Tx) => {
    await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"audit:" + orgId}))`;
    const last = await t.auditEvent.findFirst({ where: { orgId }, orderBy: { id: "desc" }, select: { hash: true } });
    const prevHash = last?.hash ?? "";
    const createdAt = new Date();
    await t.auditEvent.create({ data: { orgId, actor, kind, subject: subject as Prisma.InputJsonValue, createdAt, prevHash, hash: eventHash(prevHash, { orgId, actor, kind, subject, createdAt }) } });
  };
  return tx ? run(tx) : db.$transaction(run);
}

/** Recomputes the chain. Returns the first broken event id, or null when every link holds. */
export async function verifyChain(orgId: string): Promise<{ ok: boolean; events: number; brokenAt: string | null }> {
  const rows = await db.auditEvent.findMany({ where: { orgId }, orderBy: { id: "asc" } });
  let prev = "";
  for (const r of rows) {
    if (r.prevHash !== prev || eventHash(prev, { orgId, actor: r.actor, kind: r.kind, subject: r.subject, createdAt: r.createdAt }) !== r.hash) return { ok: false, events: rows.length, brokenAt: String(r.id) };
    prev = r.hash;
  }
  return { ok: true, events: rows.length, brokenAt: null };
}
