import { body, handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { getKey, removeKey, updateKey } from "@/lib/inventory";

type P = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";
export const GET = handle(async (_r: Request, p: P) => { const s = await session(); return json({ key: await getKey(s.orgId, (await p.params).id) }); });
export const PATCH = handle(async (req: Request, p: P) => { const s = await session(); await updateKey(s.orgId, (await p.params).id, await body(req), s.name || s.userId); return json({ ok: true }); });
export const DELETE = handle(async (_r: Request, p: P) => { const s = await session(); await removeKey(s.orgId, (await p.params).id, s.name || s.userId); return json({ ok: true }); });
