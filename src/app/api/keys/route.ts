import { body, handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";
import { addKeys, listKeys, parseNewKey } from "@/lib/inventory";

export const dynamic = "force-dynamic";
export const GET = handle(async () => { const s = await session(); return json({ keys: await listKeys(s.orgId) }); });
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ keys?: unknown[] }>(req);
  if (!Array.isArray(b.keys) || !b.keys.length) throw new HttpError(400, "Nothing to add.");
  if (b.keys.length > 200) throw new HttpError(413, "Add at most 200 keys at a time.");
  const items = b.keys.map((k) => parseNewKey((k ?? {}) as Record<string, unknown>));
  return json(await addKeys(s.orgId, items, s.name));
});
