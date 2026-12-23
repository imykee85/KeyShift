import { NextResponse, type NextRequest } from "next/server";
import { session } from "@/lib/session";
import { db } from "@/lib/db";
import { handle } from "@/lib/http";
import { exchangeCode } from "@/lib/vercel";

export const dynamic = "force-dynamic";
/** Vercel returns here after the person approves. Saved only when it started in this browser. No token is stored. */
export const GET = handle(async (req: NextRequest) => {
  const s = await session();
  const q = new URL(req.url).searchParams, state = req.cookies.get("ks-vc")?.value, code = q.get("code");
  const done = (to: URL | string) => { const res = NextResponse.redirect(to); res.cookies.set("ks-vc", "", { path: "/api/vercel", maxAge: 0 }); return res; };
  const app = (r: string) => done(new URL(`/app/scan?vercel=${r}`, req.url));
  if (!state || q.get("state") !== state || !code) return app("restart");
  const { installationId, teamId } = await exchangeCode(code, new URL("/api/vercel/callback", process.env.NEXT_PUBLIC_APP_URL || req.url).toString());
  await db.vercelInstall.upsert({ where: { orgId_installationId: { orgId: s.orgId, installationId } }, update: { teamId }, create: { orgId: s.orgId, installationId, teamId } });
  const next = q.get("next");
  return next?.startsWith("https://vercel.com/") ? done(next) : app("connected");
});
