// Opt-in scan counter from the public scanner: the body is the number 1 and nothing else. No cookies, no IP stored.
import { db } from "@/lib/db";

let pending = 0, flushing = false;
export async function POST(req: Request) {
  if ((await req.text()).trim() !== "1") return new Response(null, { status: 400 });
  pending++;
  if (!flushing) {
    flushing = true;
    const n = pending; pending = 0;
    const day = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    await db.$executeRaw`INSERT INTO scan_counts (day, n) VALUES (${day}, ${n}) ON CONFLICT (day) DO UPDATE SET n = scan_counts.n + ${n}`.catch(() => {});
    flushing = false;
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
