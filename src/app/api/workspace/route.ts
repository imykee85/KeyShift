import { body, handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { deleteWorkspace } from "@/lib/delete-workspace";

export const DELETE = handle(async (req: Request) => { const s = await session(); await deleteWorkspace(s, (await body<{ confirm?: unknown }>(req)).confirm); return json({ ok: true }); });
