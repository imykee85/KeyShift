import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { session } from "@/lib/session";
import { appSlug, githubConfigured } from "@/lib/github-app";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";
/** Sends the person to GitHub to choose which repos KeyShift may read. The cookie ties what comes back to this browser. */
export const GET = handle(async () => {
  await session();
  if (!githubConfigured()) return NextResponse.json({ error: "GitHub scanning is not available yet." }, { status: 503 });
  const state = randomBytes(18).toString("base64url");
  const res = NextResponse.redirect(`https://github.com/apps/${appSlug()}/installations/new?state=${state}`);
  res.cookies.set("ks-gh", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 3600, path: "/api/github" });
  return res;
});
