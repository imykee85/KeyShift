import { NextResponse, type NextRequest } from "next/server";
import { session } from "@/lib/session";
import { db } from "@/lib/db";
import { installationInfo, oauthConfigured, userOwnsInstallation } from "@/lib/github-app";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";
const RECENT = 15 * 60_000;
/**
 * GitHub returns here after install. An installation number is guessable, so arriving with one proves nothing: the connection is saved only when
 * it started in this browser and GitHub confirms the person may use it (OAuth), or, until that is set up, when it was installed or changed in the
 * last few minutes and no other workspace holds it.
 */
export const GET = handle(async (req: NextRequest) => {
  const s = await session();
  const q = new URL(req.url).searchParams, [state, savedId] = (req.cookies.get("ks-gh")?.value ?? "").split(".");
  const back = (r: string) => { const res = NextResponse.redirect(new URL(`/app/scan?github=${r}`, req.url)); res.cookies.set("ks-gh", "", { path: "/api/github", maxAge: 0 }); return res; };
  if (!state || (q.get("state") && q.get("state") !== state)) return back("restart");
  const id = q.get("installation_id") ?? savedId ?? "";
  if (!/^\d{1,12}$/.test(id)) return back("restart");
  const info = await installationInfo(id);
  if (oauthConfigured()) {
    const code = q.get("code");
    if (!code) {
      const u = new URL("https://github.com/login/oauth/authorize");
      u.searchParams.set("client_id", process.env.GITHUB_APP_CLIENT_ID!); u.searchParams.set("state", state);
      u.searchParams.set("redirect_uri", new URL("/api/github/callback", process.env.NEXT_PUBLIC_APP_URL || req.url).toString());
      const res = NextResponse.redirect(u);
      res.cookies.set("ks-gh", `${state}.${id}`, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/api/github" });
      return res;
    }
    if (!q.get("state") || !(await userOwnsInstallation(code, id))) return back("denied");
  } else {
    const mine = await db.githubInstall.findUnique({ where: { orgId_installationId: { orgId: s.orgId, installationId: id } } });
    const taken = !mine && (await db.githubInstall.findFirst({ where: { installationId: id } }));
    if (taken || (!mine && Date.now() - info.changedAt > RECENT)) return back("denied");
  }
  await db.githubInstall.upsert({
    where: { orgId_installationId: { orgId: s.orgId, installationId: id } },
    update: { account: info.account },
    create: { orgId: s.orgId, installationId: id, account: info.account },
  });
  return back("connected");
});
