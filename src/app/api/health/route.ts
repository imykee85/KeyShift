import { db } from "@/lib/db";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";
/** Owner self-check: which settings are present (never their values) and whether the database answers. */
export async function GET() {
  let database = "ok";
  try { await db.$queryRaw`SELECT 1`; } catch { database = "unreachable"; }
  const has = (n: string) => !!process.env[n];
  return json({ database, settings: Object.fromEntries(["DATABASE_URL", "DIRECT_URL", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "KEYSHIFT_SECRET_KEY", "CRON_SECRET", "WHOP_API_KEY", "WHOP_WEBHOOK_SECRET", "WHOP_PLAN_STARTUP", "WHOP_COMPANY_ID", "RESEND_API_KEY", "EMAIL_FROM", "NEXT_PUBLIC_APP_URL"].map((n) => [n, has(n) ? "set" : "missing"])) });
}
