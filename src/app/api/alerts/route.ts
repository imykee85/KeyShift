import { db } from "@/lib/db";
import { body, handle, json } from "@/lib/http";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  const s = await session();
  const a = await db.alert.findMany({ where: { orgId: s.orgId }, orderBy: { createdAt: "desc" }, take: 50 });
  return json({ alerts: a.map((x) => ({ id: x.id, kind: x.kind, severity: x.severity, keyId: x.keyId, text: (x.payload as { text?: string }).text ?? "", at: x.createdAt, acked: !!x.ackedAt, sent: !!x.sentAt })) });
});
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ ids?: string[] }>(req);
  await db.alert.updateMany({ where: { orgId: s.orgId, id: { in: (b.ids ?? []).slice(0, 200) } }, data: { ackedAt: new Date() } });
  return json({ ok: true });
});
