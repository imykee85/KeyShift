import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { FREE_KEY_LIMIT, isPaid } from "@/lib/plan";

export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  const s = await session();
  const o = await db.org.findUniqueOrThrow({ where: { id: s.orgId } });
  const keys = await db.key.count({ where: { orgId: s.orgId, status: "active" } });
  return json({ plan: isPaid(o) ? "startup" : "free", keys, keyLimit: isPaid(o) ? null : FREE_KEY_LIMIT, isAdmin: s.isAdmin, workspace: o.name });
});
