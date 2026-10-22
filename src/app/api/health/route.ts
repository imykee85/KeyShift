import { db } from "@/lib/db";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

const SETTINGS = ["DATABASE_URL", "DIRECT_URL", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "KEYSHIFT_SECRET_KEY", "CRON_SECRET", "WHOP_API_KEY", "WHOP_WEBHOOK_SECRET", "WHOP_PLAN_STARTUP", "WHOP_PLAN_GROWTH", "WHOP_COMPANY_ID", "RESEND_API_KEY", "EMAIL_FROM", "NEXT_PUBLIC_APP_URL", "ADMIN_EMAILS"];

/** Do the two Clerk keys belong to the same Clerk app? Compares the signing key ids each side publishes; never prints a key. */
async function clerkCheck(): Promise<string> {
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "";
  const sk = process.env.CLERK_SECRET_KEY || "";
  if (!pk || !sk) return "missing a key";
  const pkKind = pk.startsWith("pk_live_") ? "live" : pk.startsWith("pk_test_") ? "test" : "";
  const skKind = sk.startsWith("sk_live_") ? "live" : sk.startsWith("sk_test_") ? "test" : "";
  if (!pkKind) return "PROBLEM: the publishable key does not start with pk_test_ or pk_live_";
  if (!skKind) return "PROBLEM: the secret key does not start with sk_test_ or sk_live_";
  if (pkKind !== skKind) return `PROBLEM: one key is ${pkKind}, the other is ${skKind}`;
  let host = "";
  try { host = Buffer.from(pk.split("_")[2] || "", "base64").toString("utf8").replace(/\$$/, ""); } catch { /* checked below */ }
  if (!/^[a-z0-9.-]+$/i.test(host)) return "PROBLEM: the publishable key is not readable (copied with extra characters?)";
  const kids = (j: unknown) => new Set(((j as { keys?: { kid?: string }[] })?.keys || []).map((k) => k.kid || ""));
  try {
    const [front, back] = await Promise.all([
      fetch(`https://${host}/.well-known/jwks.json`, { signal: AbortSignal.timeout(6000) }),
      fetch("https://api.clerk.com/v1/jwks", { headers: { Authorization: `Bearer ${sk}` }, signal: AbortSignal.timeout(6000) }),
    ]);
    if (back.status === 401 || back.status === 403) return "PROBLEM: Clerk rejected the secret key";
    if (!front.ok || !back.ok) return `could not check (Clerk answered ${front.status}/${back.status})`;
    const a = kids(await front.json()), b = kids(await back.json());
    return [...a].some((k) => k && b.has(k)) ? `ok: both keys are from the same Clerk app (${pkKind})` : "PROBLEM: the two keys are from DIFFERENT Clerk apps";
  } catch { return "could not reach Clerk"; }
}

/** Owner self-check: which settings are present (never their values), whether the database answers, whether the Clerk keys match. */
export async function GET() {
  let database = "ok";
  try { await db.$queryRaw`SELECT 1`; } catch { database = "unreachable"; }
  const has = (n: string) => !!process.env[n];
  return json({ database, clerk: await clerkCheck(), settings: Object.fromEntries(SETTINGS.map((n) => [n, has(n) ? "set" : "missing"])) });
}
