import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { requireGrowth } from "@/lib/plan";
import { verifyChain } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  const s = await session();
  requireGrowth(await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), "The audit log");
  const events = await db.auditEvent.findMany({ where: { orgId: s.orgId }, orderBy: { id: "desc" }, take: 100 });
  return json({ chain: await verifyChain(s.orgId), events: events.map((e) => ({ id: String(e.id), kind: e.kind, actor: e.actor, subject: e.subject, at: e.createdAt, hash: e.hash.slice(0, 12) })) });
});
