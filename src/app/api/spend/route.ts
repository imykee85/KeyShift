import { after } from "next/server";
import { runOrg } from "@/lib/alerts";
import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";
import { addSpend, parseCsv } from "@/lib/inventory";
import { requirePaid } from "@/lib/plan";

export const POST = handle(async (req: Request) => {
  const s = await session();
  requirePaid(await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), "Spend tracking");
  const b = await body<{ keyId?: string; day?: string; usd?: unknown; csv?: string }>(req, 1_000_000);
  if (!b.keyId) throw new HttpError(400, "Choose a key.");
  after(() => runOrg(s.orgId, new Date(), { digest: false }).catch(() => {}));
  if (typeof b.csv === "string") return json(await addSpend(s.orgId, parseCsv(b.csv).map((r) => ({ ...r, keyId: b.keyId })), "csv"));
  return json(await addSpend(s.orgId, [{ keyId: b.keyId, day: String(b.day ?? ""), usd: b.usd }], "manual"));
});
