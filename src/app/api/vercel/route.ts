import { session } from "@/lib/session";
import { db } from "@/lib/db";
import { body, handle, json } from "@/lib/http";
import { vercelConfigured } from "@/lib/vercel";

export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  const s = await session();
  const rows = await db.vercelInstall.findMany({ where: { orgId: s.orgId }, orderBy: { createdAt: "asc" } });
  return json({ available: vercelConfigured(), connections: rows.map((r) => ({ installationId: r.installationId, team: !!r.teamId, checkedAt: r.checkedAt?.toISOString() ?? null })) });
});
/** Disconnect: we forget the installation. The keys already tracked stay. */
export const DELETE = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ installationId?: unknown }>(req);
  await db.vercelInstall.deleteMany({ where: { orgId: s.orgId, installationId: String(b.installationId ?? "") } });
  return json({ ok: true });
});
