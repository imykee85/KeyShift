import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { session } from "@/lib/session";
import { handle } from "@/lib/http";
import { vercelConfigured, vercelSlug } from "@/lib/vercel";

export const dynamic = "force-dynamic";
/** Sends the person to Vercel to approve read access. The cookie ties what comes back to this browser. */
export const GET = handle(async () => {
  await session();
  if (!vercelConfigured()) return NextResponse.json({ error: "Connecting Vercel is not available yet." }, { status: 503 });
  const state = randomBytes(18).toString("base64url");
  const res = NextResponse.redirect(`https://vercel.com/integrations/${vercelSlug()}/new?state=${state}`);
  res.cookies.set("ks-vc", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 3600, path: "/api/vercel" });
  return res;
});
