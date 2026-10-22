import { db } from "@/lib/db";
import { handle, HttpError } from "@/lib/http";
import { session } from "@/lib/session";
import { requireGrowth } from "@/lib/plan";
import { exportEvidence } from "@/lib/evidence";
import { utcDay } from "@/lib/inventory";

export const dynamic = "force-dynamic";
export const GET = handle(async (req: Request) => {
  const s = await session();
  requireGrowth(await db.org.findUniqueOrThrow({ where: { id: s.orgId } }), "Evidence export");
  const q = new URL(req.url).searchParams;
  const format = q.get("format") === "csv" ? "csv" : "pdf";
  const to = q.get("to") ? new Date(utcDay(q.get("to")!).getTime() + 86_399_999) : new Date();
  const from = q.get("from") ? utcDay(q.get("from")!) : new Date(to.getTime() - 90 * 86_400_000);
  if (from > to) throw new HttpError(400, "The start is after the end.");
  const out = await exportEvidence(s.orgId, s.name || s.userId, format, from, to);
  const name = `keyshift-evidence-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.${format}`;
  return new Response(typeof out === "string" ? out : Buffer.from(out), { headers: { "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
});
