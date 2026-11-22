import { session } from "@/lib/session";
import { db } from "@/lib/db";
import { json, handle } from "@/lib/http";
import { installationRepos } from "@/lib/github-app";

export const dynamic = "force-dynamic";
/** The GitHub accounts this workspace connected, and the repos each one allows. */
export const GET = handle(async () => {
  const s = await session();
  const rows = await db.githubInstall.findMany({ where: { orgId: s.orgId }, orderBy: { createdAt: "asc" } });
  const accounts = [];
  for (const r of rows) {
    try {
      accounts.push({ installationId: r.installationId, account: r.account, repos: await installationRepos(r.installationId) });
    } catch {
      accounts.push({ installationId: r.installationId, account: r.account, repos: [], error: "Connection no longer active. Connect GitHub again." });
    }
  }
  return json({ accounts });
});
