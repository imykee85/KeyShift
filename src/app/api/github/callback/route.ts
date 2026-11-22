import { NextResponse } from "next/server";
import { session } from "@/lib/session";
import { db } from "@/lib/db";
import { installationAccount, installationRepos } from "@/lib/github-app";
import { HttpError, handle } from "@/lib/http";

export const dynamic = "force-dynamic";
/** GitHub returns here after install. Records the installation for this workspace if GitHub can see it. */
export const GET = handle(async (req: Request) => {
  const s = await session();
  const id = new URL(req.url).searchParams.get("installation_id") ?? "";
  if (!/^\d{1,12}$/.test(id)) throw new HttpError(400, "GitHub did not return an installation.");
  await installationRepos(id); // refuses an installation GitHub cannot show us
  const account = await installationAccount(id);
  await db.githubInstall.upsert({
    where: { orgId_installationId: { orgId: s.orgId, installationId: id } },
    update: { account },
    create: { orgId: s.orgId, installationId: id, account },
  });
  return NextResponse.redirect(new URL("/app/scan?github=connected", req.url));
});
