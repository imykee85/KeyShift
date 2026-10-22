// Known-leak range lookup (k-anonymity). Only a 5-hex-character prefix ever arrives. No cookies are set, nothing is logged,
// and the per-address rate limit lives in memory only.
import { PREFIX_RE, range } from "@/lib/leak";

export const dynamic = "force-dynamic";
const hits = new Map<string, { n: number; t: number }>();
function limited(ip: string) {
  const now = Date.now(), h = hits.get(ip);
  if (!h || now - h.t > 60_000) { hits.set(ip, { n: 1, t: now }); if (hits.size > 50_000) hits.clear(); return false; }
  return ++h.n > 120;
}
export async function GET(req: Request, p: { params: Promise<{ prefix: string }> }) {
  const prefix = (await p.params).prefix.toLowerCase();
  const plain = { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*" }; // public data, never with credentials
  if (!PREFIX_RE.test(prefix) || new URL(req.url).search) return new Response("Send exactly 5 hex characters.\n", { status: 400, headers: plain });
  if (limited(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "?")) return new Response("Slow down.\n", { status: 429, headers: plain });
  try {
    return new Response((await range(prefix)).join("\n") + "\n", { headers: { ...plain, "Cache-Control": "public, max-age=300, s-maxage=300" } });
  } catch { return new Response("Unavailable.\n", { status: 503, headers: plain }); }
}
