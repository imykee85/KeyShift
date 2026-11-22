import { NextResponse } from "next/server";
import { session } from "@/lib/session";
import { appSlug, githubConfigured } from "@/lib/github-app";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";
/** Sends the person to GitHub to choose which repos KeyShift may read. */
export const GET = handle(async () => {
  await session();
  if (!githubConfigured()) return NextResponse.json({ error: "GitHub scanning is not available yet." }, { status: 503 });
  return NextResponse.redirect(`https://github.com/apps/${appSlug()}/installations/new`);
});
