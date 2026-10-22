import { json } from "@/lib/http";
import { handleWebhook } from "@/lib/whop";

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return json({ error: "too large" }, 413);
  try { const r = await handleWebhook(raw, req.headers); return json({ outcome: r.outcome }, r.status); }
  catch (e) { console.error("whop webhook failed", e instanceof Error ? e.message : ""); return json({ error: "failed" }, 500); }
}
