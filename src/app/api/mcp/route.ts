import { agentFrom } from "@/lib/agent-token";
import { body, handle, HttpError, json } from "@/lib/http";
import { answer } from "@/lib/mcp";

export const dynamic = "force-dynamic";
/** The agent endpoint (MCP over HTTP, stateless). The token in the header is the only way in. */
export const POST = handle(async (req: Request) => {
  const a = await agentFrom((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const b = await body<unknown>(req, 100_000);
  if (Array.isArray(b)) {
    if (!b.length || b.length > 20) throw new HttpError(400, "Send 1 to 20 messages.");
    const out = []; for (const m of b) { const r = await answer(a, m); if (r) out.push(r); }
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const r = await answer(a, b as object);
  return r ? json(r) : new Response(null, { status: 202 });
});
export const GET = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
