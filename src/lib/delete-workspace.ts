import { clerkClient } from "@clerk/nextjs/server";
import { db } from "./db";
import { HttpError } from "./http";
import { planOf } from "./plan";
import { clerkEnabled, requireAdmin, type Session } from "./session";
import { cancelAtPeriodEnd } from "./whop";

/** Removes a workspace and everything in it. A personal workspace takes the person's sign-in with it. Billing stops first, so nobody pays for nothing. */
export async function deleteWorkspace(s: Session, confirm: unknown) {
  requireAdmin(s);
  if (confirm !== "DELETE") throw new HttpError(400, "Type DELETE to confirm.");
  const org = await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), personal = s.orgId === s.userId;
  const clerk = clerkEnabled ? await clerkClient() : null;
  if (personal && clerk) {
    const teams = await clerk.users.getOrganizationMembershipList({ userId: s.userId, limit: 100 });
    const mine = teams.data.find((t) => t.role === "org:admin");
    if (mine) throw new HttpError(409, `You run the team "${mine.organization.name}". Switch to it and delete it first, or make someone else its admin and leave it.`);
  }
  if (org.whopMembershipId && planOf(org) !== "free") await cancelAtPeriodEnd(org.whopMembershipId);
  await db.org.delete({ where: { id: s.orgId } }); // everything else goes with it
  await db.rateLimit.deleteMany({ where: { key: { endsWith: `:${s.orgId}` } } });
  if (personal) await db.agentToken.deleteMany({ where: { userId: s.userId } });
  if (clerk) await (personal ? clerk.users.deleteUser(s.userId) : clerk.organizations.deleteOrganization(s.orgId));
}
