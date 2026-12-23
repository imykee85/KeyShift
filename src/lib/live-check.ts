// Opt-in: does a found key still work? One free, read-only call to the provider that issued it. The key is held in memory for that call
// only: never logged, stored, put in a URL or sent anywhere else. Answers: "live", "dead", or null when the provider did not say clearly.
import { randomBytes } from "node:crypto";
import { db } from "./db";
import { dayStr, utcDay } from "./inventory";
import { isPaid } from "./plan";

export type Live = "live" | "dead" | null;
interface Probe { url: string; headers: Record<string, string>; fake: string }

const rnd = (n: number) => { let s = ""; while (s.length < n) s += randomBytes(96).toString("base64").replace(/[^A-Za-z0-9]/g, ""); return s.slice(0, n); };
const bearer = (url: string, k: string, fake: string): Probe => ({ url, headers: { Authorization: `Bearer ${k}` }, fake });

/** Only calls that cost nothing and change nothing. Providers without one (fal, Runway, Higgsfield, AWS, databases, Supabase) are not checked. */
export function probeFor(provider: string, k: string): Probe | null {
  const claude = { "anthropic-version": "2023-06-01", "x-api-key": k };
  switch (provider) {
    case "openai": return k.startsWith("sk-admin-") ? bearer("https://api.openai.com/v1/organization/projects?limit=1", k, "sk-admin-" + rnd(120)) : bearer("https://api.openai.com/v1/models", k, "sk-proj-" + rnd(148));
    case "anthropic": return k.startsWith("sk-ant-admin") ? { url: "https://api.anthropic.com/v1/organizations/me", headers: claude, fake: "sk-ant-admin01-" + rnd(95) } : { url: "https://api.anthropic.com/v1/models?limit=1", headers: claude, fake: "sk-ant-api03-" + rnd(95) };
    case "gemini": case "google": return { url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", headers: { "x-goog-api-key": k }, fake: "AIza" + rnd(35) };
    case "openrouter": return bearer("https://openrouter.ai/api/v1/key", k, "sk-or-v1-" + randomBytes(32).toString("hex"));
    case "groq": return bearer("https://api.groq.com/openai/v1/models", k, "gsk_" + rnd(52));
    case "xai": return bearer("https://api.x.ai/v1/api-key", k, "xai-" + rnd(80));
    case "replicate": return bearer("https://api.replicate.com/v1/account", k, "r8_" + rnd(37));
    case "huggingface": return bearer("https://huggingface.co/api/whoami-v2", k, "hf_" + rnd(34));
    case "together": return bearer("https://api.together.xyz/v1/models", k, "tgp_v1_" + rnd(43));
    case "fireworks": return bearer("https://api.fireworks.ai/inference/v1/models", k, "fw_" + rnd(24));
    case "perplexity": return bearer("https://api.perplexity.ai/v1/models", k, "pplx-" + rnd(48));
    case "elevenlabs": return { url: "https://api.elevenlabs.io/v1/user", headers: { "xi-api-key": k }, fake: "sk_" + randomBytes(24).toString("hex") };
    case "deepseek": return bearer("https://api.deepseek.com/user/balance", k, "sk-" + randomBytes(16).toString("hex"));
    case "mistral": return bearer("https://api.mistral.ai/v1/models", k, rnd(32));
    case "cohere": return bearer("https://api.cohere.com/v1/models?page_size=1", k, rnd(40));
    case "stability": return bearer("https://api.stability.ai/v1/user/balance", k, "sk-" + rnd(48));
    case "stripe": return bearer("https://api.stripe.com/v1/balance", k, "sk_live_" + rnd(99));
    case "github": return bearer("https://api.github.com/rate_limit", k, "ghp_" + rnd(36));
    default: return null;
  }
}

/** Reads an answer. "dead" only for a plain rejection of the key itself; anything about limits, regions, addresses or outages is no answer. */
export function readAnswer(status: number, body: string): Live {
  if (status >= 200 && status < 300) return "live";
  const denied = /missing[_ ](?:scope|permission)|insufficient permissions|does not have the required permissions|permission_error/i.test(body);
  if ((status === 401 || status === 403) && denied) return "live"; // a real key, limited to other things
  if (status === 401) return /ip[_ ]|region|country|suspend|disabled|billing|quota/i.test(body) ? null : "dead";
  if (status === 400 && /API_KEY_INVALID|invalid_api_key|incorrect api key/i.test(body)) return "dead";
  return null;
}

async function ask(p: Probe): Promise<Live> {
  try {
    const r = await fetch(p.url, { headers: { ...p.headers, Accept: "application/json" }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(8000) });
    const reader = r.body?.getReader(); let text = "";
    if (r.status >= 400 && reader) { const d = new TextDecoder(); while (text.length < 4000) { const { done, value } = await reader.read(); if (done) break; text += d.decode(value, { stream: true }); } }
    await reader?.cancel().catch(() => {});
    return readAnswer(r.status, text);
  } catch { return null; } // never log: the error could carry the request
}

const honest = new Map<string, { ok: Promise<boolean>; at: number }>();
/** "Works" means nothing from an address that says yes to everyone, so it must first refuse a made-up key. Remembered for an hour. */
function refusesFakes(provider: string, p: Probe) {
  const h = honest.get(p.url);
  if (h && Date.now() - h.at < 3_600_000) return h.ok;
  const ok = ask(probeFor(provider, p.fake)!).then((a) => { if (a !== "dead") honest.delete(p.url); return a === "dead"; });
  honest.set(p.url, { ok, at: Date.now() });
  return ok;
}

export async function checkLive(provider: string, value: string): Promise<Live> {
  const p = probeFor(provider, value);
  if (!p) return null;
  const a = await ask(p);
  if (a === "live") return (await refusesFakes(provider, p)) ? "live" : null;
  // "sk-..." with no variable name was only guessed to be OpenAI's: its refusal proves nothing about the real owner.
  if (a === "dead" && provider === "openai" && !/^sk-(?:proj|svcacct|admin)-|T3BlbkFJ/.test(value)) return null;
  return a;
}

/** Takes up to `want` checks from today's allowance: enough for real use, useless for testing stolen keys in bulk. Returns how many it got. */
export async function allowance(orgId: string, want: number, now = new Date()): Promise<number> {
  if (want <= 0) return 0;
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } }), max = isPaid(org) ? 300 : 20, day = utcDay(dayStr(now));
  await db.org.updateMany({ where: { id: orgId, OR: [{ liveDay: null }, { liveDay: { lt: day } }] }, data: { liveDay: day, liveUsed: 0 } });
  const rows = await db.$queryRaw<{ got: number }[]>`WITH o AS (SELECT id, live_used FROM orgs WHERE id = ${orgId} FOR UPDATE)
    UPDATE orgs SET live_used = o.live_used + LEAST(${want}::int, GREATEST(0, ${max}::int - o.live_used)) FROM o WHERE orgs.id = o.id
    RETURNING LEAST(${want}::int, GREATEST(0, ${max}::int - o.live_used))::int AS got`;
  return rows[0]?.got ?? 0;
}

/** Checks several keys, five at a time, inside today's allowance. The answer is keyed by fingerprint; missing means not checked. */
export async function checkMany(orgId: string, items: { provider: string; fingerprint: string; value: string }[]): Promise<Map<string, "live" | "dead">> {
  const able = items.filter((i) => probeFor(i.provider, i.value)), out = new Map<string, "live" | "dead">();
  const list = able.slice(0, await allowance(orgId, able.length));
  for (let i = 0; i < list.length; i += 5) await Promise.all(list.slice(i, i + 5).map(async (x) => { const a = await checkLive(x.provider, x.value); if (a) out.set(x.fingerprint, a); }));
  return out;
}
