import { db } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/http";
import { requireAdmin, session } from "@/lib/session";
import { cancelAtPeriodEnd } from "@/lib/whop";

export const POST = handle(async () => {
  const s = await session(); requireAdmin(s);
  const o = await db.org.findUniqueOrThrow({ where: { id: s.orgId } });
  if (!o.whopMembershipId) throw new HttpError(400, "There is no plan to cancel.");
  await cancelAtPeriodEnd(o.whopMembershipId);
  return json({ ok: true });
});
