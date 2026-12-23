import { session } from "@/lib/session";
import { db } from "@/lib/db";
import { json, body, handle, HttpError } from "@/lib/http";
import { FREE_KEY_LIMIT, isPaid } from "@/lib/plan";
import { exposureScore, PROVIDERS } from "@/lib/core/detect";
import { scanRepo } from "@/lib/github-app";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Scans one repo the workspace connected. Returns fingerprints and locations only; no source text is kept. */
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ installationId?: unknown; fullName?: unknown }>(req);
  const installationId = String(b.installationId ?? "");
  const fullName = String(b.fullName ?? "");
  if (!/^\d{1,12}$/.test(installationId)) throw new HttpError(400, "Pick a GitHub connection first.");
  if (!/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(fullName)) throw new HttpError(400, "Pick a repo first.");
  const ok = await db.githubInstall.findUnique({ where: { orgId_installationId: { orgId: s.orgId, installationId } } });
  if (!ok) throw new HttpError(404, "That GitHub connection is not in this workspace.");
  const r = await scanRepo(installationId, fullName);
  const org = await db.org.findUniqueOrThrow({ where: { id: s.orgId } });
  const listed = [...r.findings].sort((a, b) => exposureScore(b) - exposureScore(a) || Number(b.isAI) - Number(a.isAI)).slice(0, isPaid(org) ? undefined : FREE_KEY_LIMIT);
  return json({
    repo: fullName,
    files: r.files,
    truncated: r.truncated,
    locked: r.findings.length - listed.length,
    findings: listed.map((f) => ({ provider: f.provider, providerName: PROVIDERS[f.provider] ?? f.provider, isAI: f.isAI, fingerprint: f.fingerprint, prefix: f.prefix, last4: f.last4, public: f.public, hardcoded: f.hardcoded, locations: f.locations.map((l) => ({ source: l.source, variable: l.variable, line: l.line })) })),
  });
});
