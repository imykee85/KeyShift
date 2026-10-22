import { db } from "@/lib/db";
import { body, handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { requirePaid } from "@/lib/plan";
import { declareIncident, knownRuntimes, listIncidents } from "@/lib/incidents";

export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  const s = await session();
  const components = await db.component.findMany({ where: { orgId: s.orgId }, orderBy: { name: "asc" }, select: { kind: true, name: true } });
  return json({ incidents: await listIncidents(s.orgId), runtimes: await knownRuntimes(s.orgId), components });
});
export const POST = handle(async (req: Request) => {
  const s = await session();
  requirePaid(await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), "Incident mode");
  return json(await declareIncident(s.orgId, s.name || s.userId, await body(req)));
});
