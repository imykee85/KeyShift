// Called by the customer's own runner (GitHub Action) with the workspace's ingest token. Accepts only daily dollar amounts.
import { after } from "next/server";
import { runOrg } from "@/lib/alerts";
import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/http";
import { addSpend, setVerifiedCaps } from "@/lib/inventory";
import { isPaid } from "@/lib/plan";
import { sha256 } from "@/lib/secret-box";

export const POST = handle(async (req: Request) => {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!/^ksi_[A-Za-z0-9_-]{20,}$/.test(token)) throw new HttpError(401, "Missing or malformed ingest token.");
  const org = await db.org.findUnique({ where: { ingestTokenHash: sha256(token) } });
  if (!org) throw new HttpError(401, "Unknown ingest token.");
  if (!isPaid(org)) throw new HttpError(402, "Spend tracking is part of the Startup plan.", "UPGRADE");
  const b = await body<{ rows?: { key?: string; provider?: unknown; tail?: unknown; fingerprint?: string; day?: string; usd?: unknown }[]; caps?: { key?: string; fingerprint?: string; cap_usd?: unknown; period?: unknown }[] }>(req, 2_000_000);
  const capsSaved = Array.isArray(b.caps) ? await setVerifiedCaps(org.id, b.caps) : 0;
  if (!Array.isArray(b.rows) && Array.isArray(b.caps)) return json({ saved: 0, unmatched: [], capsSaved });
  if (!Array.isArray(b.rows)) throw new HttpError(400, 'Send {"rows":[{"key":"label or fingerprint","day":"YYYY-MM-DD","usd":12.5}]}.');
  const rows = b.rows.map((r) => ({ label: r.key, provider: typeof r.provider === "string" ? r.provider.slice(0, 40) : undefined, tail: /^[A-Za-z0-9_-]{3,4}$/.test(String(r.tail ?? "")) ? String(r.tail) : undefined, fingerprint: /^[a-f0-9]{64}$/.test(String(r.fingerprint ?? r.key)) ? String(r.fingerprint ?? r.key) : undefined, day: String(r.day ?? ""), usd: r.usd }));
  const saved = await addSpend(org.id, rows, "runner");
  after(() => runOrg(org.id, new Date(), { digest: false }).catch(() => {}));
  return json({ ...saved, capsSaved });
});
