import { clerkClient } from "@clerk/nextjs/server";
import { db } from "./db";
import { HttpError } from "./http";
import { clerkEnabled } from "./session";
import { sha256 } from "./secret-box";

export interface Agent { id: string; orgId: string; canWrite: boolean; actor: string }
const member = new Map<string, number>(), calls = new Map<string, { n: number; at: number }>();
const PER_MINUTE = 120;

/** Someone removed from a team loses their agent's access too. Checked with Clerk, remembered for 5 minutes. */
async function stillMember(orgId: string, userId: string) {
  if (orgId === userId || !clerkEnabled) return true;
  const k = `${orgId}|${userId}`;
  if ((member.get(k) ?? 0) > Date.now()) return true;
  const r = await (await clerkClient()).organizations.getOrganizationMembershipList({ organizationId: orgId, userId: [userId], limit: 1 });
  if (!r.data.length) return false;
  member.set(k, Date.now() + 5 * 60_000);
  return true;
}

export async function agentFrom(token: string): Promise<Agent> {
  const t = /^ksm_[A-Za-z0-9_-]{20,}$/.test(token) ? await db.agentToken.findUnique({ where: { tokenHash: sha256(token) } }) : null;
  if (!t) throw new HttpError(401, "Unknown agent token. Make one in KeyShift: Settings, Agents.");
  const c = calls.get(t.id);
  if (!c || Date.now() - c.at > 60_000) calls.set(t.id, { n: 1, at: Date.now() });
  else if (++c.n > PER_MINUTE) throw new HttpError(429, "Too many requests. Wait a minute.");
  if (!(await stillMember(t.orgId, t.userId))) { await db.agentToken.deleteMany({ where: { id: t.id } }); throw new HttpError(401, "This person is no longer in the workspace."); }
  if (!t.lastUsedAt || Date.now() - t.lastUsedAt.getTime() > 60_000) await db.agentToken.updateMany({ where: { id: t.id }, data: { lastUsedAt: new Date() } });
  return { id: t.id, orgId: t.orgId, canWrite: t.canWrite, actor: `${t.userName || "Someone"} via ${t.name}`.slice(0, 120) };
}
