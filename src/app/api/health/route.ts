import { db } from "@/lib/db";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

const SETTINGS = ["KS_VERCEL_SLUG", "KS_VERCEL_CLIENT_ID", "KS_VERCEL_CLIENT_SECRET", "DATABASE_URL", "DIRECT_URL", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "KEYSHIFT_SECRET_KEY", "CRON_SECRET", "WHOP_API_KEY", "WHOP_WEBHOOK_SECRET", "WHOP_PLAN_STARTUP", "WHOP_PLAN_GROWTH", "WHOP_COMPANY_ID", "RESEND_API_KEY", "GITHUB_APP_ID", "GITHUB_APP_SLUG", "GITHUB_APP_PRIVATE_KEY", "GITHUB_WEBHOOK_SECRET", "GITHUB_APP_CLIENT_ID", "GITHUB_APP_CLIENT_SECRET", "EMAIL_FROM", "NEXT_PUBLIC_APP_URL", "ADMIN_EMAILS"];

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
  const get = async (label: string, url: string, headers?: Record<string, string>) => {
    try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) }); return { label, status: r.status, body: r.ok ? await r.json() : null, err: "" }; }
    catch (e) { return { label, status: 0, body: null, err: e instanceof Error ? `${e.name}: ${e.message}` : "unknown" }; }
  };
  const [front, back] = await Promise.all([get("frontend", `https://${host}/.well-known/jwks.json`), get("backend", "https://api.clerk.com/v1/jwks", { Authorization: `Bearer ${sk}` })]);
  if (back.status === 401 || back.status === 403) return "PROBLEM: Clerk rejected the secret key";
  for (const r of [front, back]) if (!r.body) return `could not check: ${r.label} request ${r.status ? "answered " + r.status : "failed (" + r.err.replace(sk, "***") + ")"}; frontend host ${host}`;
  const a = kids(front.body), b = kids(back.body);
  return [...a].some((k) => k && b.has(k)) ? `ok: both keys are from the same Clerk app (${pkKind})` : `PROBLEM: the two keys are from DIFFERENT Clerk apps (publishable key points at ${host})`;
}

/** Owner self-check: which settings are present (never their values), whether the database answers, whether the Clerk keys match. */
export async function GET() {
  let database = "ok";
  try { await db.$queryRaw`SELECT 1`; } catch { database = "unreachable"; }
  const has = (n: string) => !!process.env[n];
  return json({ database, clerk: await clerkCheck(), settings: Object.fromEntries(SETTINGS.map((n) => [n, has(n) ? "set" : "missing"])) });
}
