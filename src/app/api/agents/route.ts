import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/http";
import { cleanText } from "@/lib/inventory";
import { newAgentToken, sha256 } from "@/lib/secret-box";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
/** Your own agents; workspace admins see and can remove everyone's. */
export const GET = handle(async () => {
  const s = await session();
  const rows = await db.agentToken.findMany({ where: { orgId: s.orgId, ...(s.isAdmin ? {} : { userId: s.userId }) }, orderBy: { createdAt: "asc" } });
  return json({ agents: rows.map((t) => ({ id: t.id, name: t.name, by: t.userName, canWrite: t.canWrite, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt })) });
});
/** The token is shown once; only its hash is kept. */
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ name?: unknown; canWrite?: unknown }>(req);
  const name = cleanText(b.name, 40, "Name", true)!;
  if ((await db.agentToken.count({ where: { orgId: s.orgId, userId: s.userId } })) >= 10) throw new HttpError(400, "You have 10 agents connected. Remove one first.");
  const token = newAgentToken(), canWrite = b.canWrite === true;
  await db.agentToken.create({ data: { orgId: s.orgId, userId: s.userId, userName: s.name.slice(0, 60), name, canWrite, tokenHash: sha256(token) } });
  await audit(s.orgId, s.name || s.userId, "agent_connected", { name, canWrite });
  return json({ token });
});
export const DELETE = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ id?: unknown }>(req);
  const t = await db.agentToken.findFirst({ where: { id: String(b.id ?? ""), orgId: s.orgId, ...(s.isAdmin ? {} : { userId: s.userId }) } });
  if (!t) throw new HttpError(404, "That agent is already gone.");
  await db.agentToken.delete({ where: { id: t.id } });
  await audit(s.orgId, s.name || s.userId, "agent_removed", { name: t.name });
  return json({ ok: true });
});
