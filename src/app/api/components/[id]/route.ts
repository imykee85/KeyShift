import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";

type P = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req: Request, p: P) => {
  const s = await session(); const id = (await p.params).id;
  const b = await body<{ highConcentration?: boolean }>(req);
  const r = await db.component.updateMany({ where: { id, orgId: s.orgId }, data: { highConcentration: !!b.highConcentration } });
  if (!r.count) throw new HttpError(404, "That component isn't in this workspace.");
  return json({ ok: true });
});
export const DELETE = handle(async (_r: Request, p: P) => {
  const s = await session(); const id = (await p.params).id;
  const r = await db.component.deleteMany({ where: { id, orgId: s.orgId } });
  if (!r.count) throw new HttpError(404, "That component isn't in this workspace.");
  return json({ ok: true });
});
