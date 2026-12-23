import { after } from "next/server";
import { session } from "@/lib/session";
import { json, body, handle } from "@/lib/http";
import { PROVIDERS } from "@/lib/core/detect";
import { assertRepo, scanAndTrack } from "@/lib/repo-watch";
import { limit } from "@/lib/limit";
import { runOrg } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
/** Scans one repo the workspace connected, tracks what it finds and keeps watching the repo. No source text is kept. */
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ installationId?: unknown; fullName?: unknown }>(req);
  const installationId = String(b.installationId ?? ""), fullName = String(b.fullName ?? "");
  await assertRepo(s.orgId, installationId, fullName);
  await limit(`scan:${s.orgId}`, 10, 600);
  const r = await scanAndTrack(s.orgId, installationId, fullName, s.name || s.userId);
  after(() => runOrg(s.orgId, new Date(), { digest: false }).catch(() => {}));
  const ids = new Map(r.keys.map((k) => [k.fingerprint, k.id]));
  return json({ ...r, keys: undefined, findings: r.findings.map((f) => ({ id: ids.get(f.fingerprint) ?? null, provider: f.provider, providerName: PROVIDERS[f.provider] ?? f.provider, isAI: f.isAI, fingerprint: f.fingerprint, prefix: f.prefix, last4: f.last4, public: f.public, hardcoded: f.hardcoded, committed: !!f.committed, publicRepo: !!f.publicRepo, live: f.live ?? null, locations: f.locations })) });
});
