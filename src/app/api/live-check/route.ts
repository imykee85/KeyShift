import { createHash } from "node:crypto";
import { body, handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";
import { PROVIDERS } from "@/lib/core/detect";
import { checkMany } from "@/lib/live-check";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** The Scan screen's opt-in: the person ticked "test these keys" for this one scan. Values are used for one call each and dropped. */
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ consent?: unknown; keys?: { provider?: unknown; value?: unknown }[] }>(req, 60_000);
  if (b.consent !== true) throw new HttpError(400, "Tick the box to test keys.");
  if (!Array.isArray(b.keys) || !b.keys.length || b.keys.length > 50) throw new HttpError(400, "Send 1 to 50 keys.");
  const items = b.keys.map((k) => {
    if (typeof k?.provider !== "string" || !PROVIDERS[k.provider] || typeof k.value !== "string" || !/^[\x21-\x7e]{16,500}$/.test(k.value)) throw new HttpError(400, "That request could not be read.");
    return { provider: k.provider, value: k.value, fingerprint: createHash("sha256").update(k.value).digest("hex") };
  });
  return json({ results: Object.fromEntries(await checkMany(s.orgId, items)) });
});
