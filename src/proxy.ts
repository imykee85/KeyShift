import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// Public: the scanner and legal pages, sign-in, and the endpoints that authenticate themselves (Whop signature, ingest token, CRON_SECRET).
const isPublic = createRouteMatcher(["/", "/privacy", "/terms", "/sign-in(.*)", "/sign-up(.*)", "/api/webhooks/whop", "/api/webhooks/github", "/keyshift.tgz", "/keyshift-(\\d+).tgz", "/api/ingest/spend", "/api/ingest/keys", "/api/cron/daily", "/api/mcp", "/api/leak/(.*)", "/api/metrics/scan", "/api/health"]);
const enabled = !!(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);

export default enabled
  ? clerkMiddleware(async (auth, req) => { if (!isPublic(req)) await auth.protect(); })
  : () => NextResponse.next();

export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:html?|css|m?js(?!on)|png|svg|ico|webp|jpe?g|txt|xml|webmanifest)).*)", "/(api|trpc)(.*)"],
};
