// The CLI's --push: fingerprints and metadata only, with the workspace's ingest token. Documented in docs/privacy-design.md.
import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/http";
import { addKeys, parseNewKey } from "@/lib/inventory";
import { after } from "next/server";
import { runOrg } from "@/lib/alerts";
import { agentFrom } from "@/lib/agent-token";
import { sha256 } from "@/lib/secret-box";

const ALLOWED = new Set(["provider", "fingerprint", "prefix", "last4", "host", "ref", "varName", "exposure", "context", "runtimeRef", "tool", "agentReadable", "fileMode", "gitTracked"]);
export const POST = handle(async (req: Request) => {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!/^ks[im]_[A-Za-z0-9_-]{20,}$/.test(token)) throw new HttpError(401, "Missing or malformed token.");
  const agent = token.startsWith("ksm_") ? await agentFrom(token) : null;
  if (agent && !agent.canWrite) throw new HttpError(403, "This agent can only read. Turn on changes for it in Settings, Agents.");
  const org = agent ? { id: agent.orgId } : await db.org.findUnique({ where: { ingestTokenHash: sha256(token) } });
  if (!org) throw new HttpError(401, "Unknown token.");
  const b = await body<{ keys?: Record<string, unknown>[] }>(req, 500_000);
  if (!Array.isArray(b.keys) || !b.keys.length || b.keys.length > 500) throw new HttpError(400, "Send 1 to 500 keys.");
  for (const k of b.keys) for (const f of Object.keys(k)) if (!ALLOWED.has(f)) throw new HttpError(400, `Unexpected field "${f.slice(0, 30)}".`);
  const r = await addKeys(org.id, b.keys.map(parseNewKey), undefined, agent?.actor ?? "cli");
  after(() => runOrg(org.id, new Date(), { digest: false }).catch(() => {}));
  return json({ ...r, leakMatches: r.leakMatches.length });
});
