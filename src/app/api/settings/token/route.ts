import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { requireAdmin, session } from "@/lib/session";
import { requirePaid } from "@/lib/plan";
import { newIngestToken, sha256 } from "@/lib/secret-box";

/** Makes a new ingest token for the spend runner. Shown once; only its hash is stored; the old one stops working. */
export const POST = handle(async () => {
  const s = await session(); requireAdmin(s);
  requirePaid(await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), "The spend runner");
  const token = newIngestToken();
  await db.org.update({ where: { id: s.orgId }, data: { ingestTokenHash: sha256(token) } });
  return json({ token });
});
