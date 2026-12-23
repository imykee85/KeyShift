import { body, handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";
import { addKeys, listKeys, parseNewKey } from "@/lib/inventory";
import { after } from "next/server";
import { db } from "@/lib/db";
import { runOrg } from "@/lib/alerts";
import { openFromLeakMatch } from "@/lib/incidents";

export const dynamic = "force-dynamic";
export const GET = handle(async () => { const s = await session(); return json({ keys: await listKeys(s.orgId) }); });
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ keys?: unknown[] }>(req);
  if (!Array.isArray(b.keys) || !b.keys.length) throw new HttpError(400, "Nothing to add.");
  if (b.keys.length > 200) throw new HttpError(413, "Add at most 200 keys at a time.");
  const items = b.keys.map((k) => parseNewKey((k ?? {}) as Record<string, unknown>));
  await db.ignoredKey.deleteMany({ where: { orgId: s.orgId, fingerprint: { in: items.map((i) => i.fingerprint) } } }); // added on purpose
  const r = await addKeys(s.orgId, items, s.name, s.name || s.userId);
  if (r.leakMatches.length) {
    // Found in the known-leak list: an exposure alert per key and a pre-filled incident.
    await db.alert.createMany({ data: r.leakMatches.map((keyId) => ({ orgId: s.orgId, keyId, kind: "exposure", severity: "critical", dedupe: `leak:${keyId}`, payload: { text: "This key appears in a list of publicly exposed keys. Treat it as exposed and rotate it now." } })), skipDuplicates: true });
    await openFromLeakMatch(s.orgId, s.name || s.userId, r.leakMatches);
  }
  after(() => runOrg(s.orgId, new Date(), { digest: false }).catch(() => {}));
  return json({ added: r.added, updated: r.updated, leakMatches: r.leakMatches.length });
});
