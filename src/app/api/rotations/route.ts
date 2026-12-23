import { body, handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";
import { markRotated } from "@/lib/inventory";
import { db } from "@/lib/db";
import { requirePaid } from "@/lib/plan";

export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ ids?: unknown; method?: unknown; newFingerprint?: unknown; newLast4?: unknown; newPrefix?: unknown }>(req);
  const ids = Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
  if (!ids.length) throw new HttpError(400, "Choose at least one key.");
  const method = ["manual", "playbook", "incident"].includes(String(b.method)) ? String(b.method) : "manual";
  if (method === "incident") requirePaid(await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), "Incident mode");
  await markRotated(s.orgId, ids, s.name || s.userId, method, typeof b.newFingerprint === "string" ? b.newFingerprint : null, { last4: b.newLast4, prefix: b.newPrefix });
  return json({ ok: true, rotated: ids.length });
});
