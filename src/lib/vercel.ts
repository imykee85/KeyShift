// Reads a connected Vercel account's environment variables (read-only). Values are read into memory, checked and dropped.
// A saved "Secret" can never be read back from Vercel, so those are tracked by name only. No Vercel token is ever stored:
// a short-lived one is made from our client secret and the installation id each time.
import { createHash } from "node:crypto";
import { db } from "./db";
import { HttpError } from "./http";
import { addKeys, type NewKey } from "./inventory";
import { exposureScore, nameRule, NON_AI, PUBLIC_PREFIX, scanText, type Finding } from "./core/detect";
import { checkMany } from "./live-check";
import { settled } from "./repo-watch";
import { FREE_KEY_LIMIT, isPaid } from "./plan";

const API = "https://api.vercel.com";
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
export const vercelSlug = () => process.env.KS_VERCEL_SLUG!;
export const vercelConfigured = () => !!(process.env.KS_VERCEL_SLUG && process.env.KS_VERCEL_CLIENT_ID && process.env.KS_VERCEL_CLIENT_SECRET);

async function tokenCall(params: Record<string, string>) {
  const r = await fetch(`${API}/v2/oauth/access_token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, cache: "no-store", signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ client_id: process.env.KS_VERCEL_CLIENT_ID!, client_secret: process.env.KS_VERCEL_CLIENT_SECRET!, ...params }) });
  if (!r.ok) throw new HttpError(502, "Vercel did not accept the connection. Connect Vercel again.");
  return (await r.json()) as { access_token: string; installation_id?: string; team_id?: string | null };
}
/** The one-time code Vercel sends back proves the person installed it on their own account. */
export async function exchangeCode(code: string, redirectUri: string) {
  const t = await tokenCall({ code, redirect_uri: redirectUri });
  if (!t.installation_id) throw new HttpError(502, "Vercel did not say which account this is. Connect Vercel again.");
  return { installationId: t.installation_id, teamId: t.team_id ?? null };
}

async function get<T>(path: string, token: string, teamId: string | null): Promise<T> {
  const u = new URL(API + path);
  if (teamId) u.searchParams.set("teamId", teamId);
  const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new HttpError(502, r.status === 401 || r.status === 403 ? "Vercel refused access. Connect Vercel again." : "Vercel is unavailable right now. Please try again.");
  return (await r.json()) as T;
}

interface Env { id: string; key: string; value?: string; type?: string; visibility?: string; target?: string[] | string; system?: boolean }
const isSecret = (e: Env) => e.visibility === "secret" || e.type === "sensitive" || e.type === "secret";
/** Daily: reread every connection, so a new variable shows up without anyone asking. */
export async function recheckVercel() {
  if (!vercelConfigured()) return 0;
  let n = 0;
  for (const v of await db.vercelInstall.findMany()) await syncVercel(v.orgId, v.installationId, "daily check").then(() => n++).catch(() => {});
  return n;
}
export interface SyncResult { projects: number; variables: number; readable: number; secrets: number; tracked: number; added: number; over: number; notes: string[] }

/** Reads every project's variables, finds keys, and tracks them. */
export async function syncVercel(orgId: string, installationId: string, actor: string): Promise<SyncResult> {
  const row = await db.vercelInstall.findUnique({ where: { orgId_installationId: { orgId, installationId } } });
  if (!row) throw new HttpError(404, "Connect Vercel first.");
  const token = (await tokenCall({ grant_type: "client_credentials", installation_id: installationId })).access_token;
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const until = Date.now() + 80_000;
  const projects: { id: string; name: string }[] = [];
  let from: string | number | null = null, late = false;
  do {
    const r: { projects?: { id: string; name: string }[]; pagination?: { next?: string | number | null } } = await get(`/v10/projects?limit=100${from ? `&from=${from}` : ""}`, token, row.teamId);
    projects.push(...(r.projects ?? [])); from = r.pagination?.next ?? null;
  } while (from && projects.length < 300);

  const values = new Map<string, string>(); // only filled for the opt-in live check
  const found: { f: Finding; item: NewKey }[] = [];
  let variables = 0, readable = 0, secrets = 0, unread = 0;
  for (const p of projects) {
    if (Date.now() > until) { late = true; break; }
    const list = await get<{ envs?: Env[] } | Env[]>(`/v10/projects/${p.id}/env`, token, row.teamId);
    for (const e of (Array.isArray(list) ? list : list.envs ?? []).filter((e) => !e.system && e.type !== "system")) {
      variables++;
      const ref = `${p.name} · ${[e.target ?? []].flat().join(", ") || "default"}`.slice(0, 200);
      const varName = /^[A-Za-z_$][A-Za-z0-9_$.\-]{0,119}$/.test(e.key) ? e.key : null;
      const base = { label: e.key.slice(0, 120), host: "vercel", ref, varName, runtimeRef: p.name.slice(0, 200), context: "host_store", gitTracked: false };
      if (isSecret(e)) {
        secrets++;
        const provider = nameRule(e.key);
        if (!provider || provider === "google") continue; // a Firebase or Maps key is meant to be public
        // Already tracked at this place (perhaps with its real value, pasted in): leave that one alone.
        if (await db.keyLocation.findFirst({ where: { host: "vercel", ref, varName: varName ?? "", key: { orgId, NOT: { fingerprint: sha(`vercel:${p.id}:${e.key}`) } } } })) continue;
        const isPublic = PUBLIC_PREFIX.test(e.key);
        const f: Finding = { provider, isAI: !NON_AI.has(provider), fingerprint: sha(`vercel:${p.id}:${e.key}`), prefix: null, last4: "", locations: [], public: isPublic, hardcoded: false };
        found.push({ f, item: { ...base, provider, fingerprint: f.fingerprint, prefix: null, last4: "", exposure: isPublic ? "public" : null } });
        continue;
      }
      if (Date.now() > until) { late = true; unread++; continue; }
      let value = e.type === "plain" ? e.value : undefined;
      if (value === undefined) value = (await get<{ value?: string }>(`/v1/projects/${p.id}/env/${e.id}`, token, row.teamId).catch(() => ({ value: undefined }))).value;
      if (typeof value !== "string") { unread++; continue; }
      readable++;
      const hash = async (v: string) => { const h = sha(v); if (org.liveCheck) values.set(h, v); return h; };
      for (const f of await scanText(`${e.key}=${value.replace(/[\r\n]+/g, " ")}`, ref, hash)) {
        if (f.provider === "google" && !org.liveCheck) continue;
        found.push({ f, item: { ...base, provider: f.provider, fingerprint: f.fingerprint, prefix: f.prefix, last4: f.last4, exposure: f.public ? "public" : null } });
      }
    }
  }

  const skip = await settled(orgId);
  const wanted = found.filter((x) => !skip.has(x.f.fingerprint)).sort((a, b) => exposureScore(b.f) - exposureScore(a.f) || Number(b.f.isAI) - Number(a.f.isAI));
  const known = new Set((await db.key.findMany({ where: { orgId, fingerprint: { in: wanted.map((x) => x.f.fingerprint) } }, select: { fingerprint: true } })).map((k) => k.fingerprint));
  let room = isPaid(org) ? Infinity : Math.max(0, FREE_KEY_LIMIT - (await db.key.count({ where: { orgId, status: "active" } })));
  const fresh = new Set<string>(); let over = 0;
  for (const { f } of wanted) if (!known.has(f.fingerprint) && !fresh.has(f.fingerprint)) { if (room-- > 0) fresh.add(f.fingerprint); else over++; }
  const kept = wanted.filter((x) => known.has(x.f.fingerprint) || fresh.has(x.f.fingerprint));
  if (values.size) {
    const res = await checkMany(orgId, [...new Set(kept.map((x) => x.f.fingerprint))].flatMap((h) => { const value = values.get(h), x = kept.find((k) => k.f.fingerprint === h)!; return value ? [{ provider: x.f.provider, fingerprint: h, value }] : []; }));
    for (const x of kept) x.item.live = res.get(x.f.fingerprint);
    values.clear();
  }
  // A Google web key only matters when Gemini accepts it.
  const items = kept.flatMap(({ item }) => item.provider !== "google" ? [item] : item.live === "live" ? [{ ...item, provider: "gemini", exposure: "public" }] : []);
  const r = items.length ? await addKeys(orgId, items, undefined, actor) : { added: 0 };

  const notes: string[] = [];
  if (late) notes.push("This account is very large, so the check stopped early.");
  if (unread) notes.push(`${unread} variable${unread === 1 ? "" : "s"} could not be read.`);
  await db.vercelInstall.update({ where: { id: row.id }, data: { checkedAt: new Date() } });
  return { projects: projects.length, variables, readable, secrets, tracked: new Set(items.map((i) => i.fingerprint)).size, added: r.added, over, notes };
}
