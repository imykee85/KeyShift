import { db } from "@/lib/db";
import { body, handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { requirePaid } from "@/lib/plan";
import { getIncident, updateIncident } from "@/lib/incidents";

type P = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";
export const GET = handle(async (_r: Request, p: P) => { const s = await session(); return json({ incident: await getIncident(s.orgId, (await p.params).id) }); });
export const PATCH = handle(async (req: Request, p: P) => {
  const s = await session();
  requirePaid(await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), "Incident mode");
  const id = (await p.params).id;
  await updateIncident(s.orgId, id, s.name || s.userId, await body(req));
  return json({ incident: await getIncident(s.orgId, id) });
});
