import { handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { removeLocation } from "@/lib/inventory";

type P = { params: Promise<{ id: string; locId: string }> };
export const DELETE = handle(async (_r: Request, p: P) => { const s = await session(); const { id, locId } = await p.params; await removeLocation(s.orgId, id, locId); return json({ ok: true }); });
