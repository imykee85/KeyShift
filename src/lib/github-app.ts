// GitHub App access for reading a customer's repos. Read-only: the app asks for Contents only.
// Settings (Vercel): GITHUB_APP_ID and GITHUB_APP_SLUG (Config), GITHUB_APP_PRIVATE_KEY (Secret).
import { createHash, createSign } from "node:crypto";
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { HttpError } from "./http";
import { scanText, type Finding } from "./core/detect";

export const githubConfigured = () => !!(process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY && process.env.GITHUB_APP_SLUG);
export const appSlug = () => process.env.GITHUB_APP_SLUG ?? "";

const API = "https://api.github.com";
const MAX_BYTES = 3_000_000; // one file
const MAX_TOTAL = 400_000_000; // everything unpacked
const FIRST_COMMITS = 300; // history read on the first scan
const BUDGET_MS = 90_000;
const MAX_HISTORY_FILES = 1500; // file versions fetched because GitHub left their diff out; keeps well inside its hourly limit
const SKIP = /(^|\/)(node_modules|\.git|dist|build|\.next|vendor)\/|\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|webm|glb|mp3|wav|m4a|ogg|avif|heic|psd|jar|so|dylib|dll|exe|bin|onnx|woff2?|ttf|mp4|mov|wasm|lock|whl|pyc|class|o|a|parquet|sqlite|db)$|package-lock\.json$|pnpm-lock\.yaml$/i;

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

function appJwt(): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: process.env.GITHUB_APP_ID }));
  const key = (process.env.GITHUB_APP_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(key).toString("base64url");
  return `${head}.${body}.${sig}`;
}

async function gh<T>(path: string, token: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if ((r.status === 403 || r.status === 429) && (r.headers.get("x-ratelimit-remaining") === "0" || r.headers.has("retry-after"))) throw new HttpError(503, "GitHub's hourly limit for this connection is used up. Try again in an hour.");
  if (r.status === 404 || r.status === 403) throw new HttpError(404, "GitHub did not allow that. Check the repo is included in the app's access.");
  if (r.status === 409) throw new HttpError(409, "That repo is empty.");
  if (!r.ok) throw new HttpError(502, "GitHub is unavailable right now. Please try again.");
  return (await r.json()) as T;
}

/** A short-lived token for one installation (the customer's account or org). */
export async function installationToken(installationId: string): Promise<string> {
  const r = await fetch(`${API}/app/installations/${encodeURIComponent(installationId)}/access_tokens`, { method: "POST", headers: { Authorization: `Bearer ${appJwt()}`, Accept: "application/vnd.github+json" }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new HttpError(404, "That GitHub connection is no longer active. Connect GitHub again.");
  return ((await r.json()) as { token: string }).token;
}

export async function installationAccount(installationId: string): Promise<string> {
  const j = await gh<{ account: { login: string } }>(`/app/installations/${encodeURIComponent(installationId)}`, appJwt());
  return j.account.login;
}

export interface RepoRef { fullName: string; defaultBranch: string; private: boolean }
export async function installationRepos(installationId: string): Promise<RepoRef[]> {
  const token = await installationToken(installationId);
  const out: RepoRef[] = [];
  for (let page = 1; page <= 10; page++) {
    const j = await gh<{ total_count?: number; repositories: { full_name: string; default_branch: string; private: boolean }[] }>(`/installation/repositories?per_page=100&page=${page}`, token);
    out.push(...j.repositories.map((r) => ({ fullName: r.full_name, defaultBranch: r.default_branch, private: r.private })));
    if (j.repositories.length < 100) break;
  }
  return out;
}

/** Who installed it and when it last changed, for checking that a connection belongs to the person claiming it. */
export async function installationInfo(installationId: string) {
  const j = await gh<{ account: { login: string }; created_at: string; updated_at: string }>(`/app/installations/${encodeURIComponent(installationId)}`, appJwt());
  return { account: j.account.login, changedAt: Math.max(Date.parse(j.created_at) || 0, Date.parse(j.updated_at) || 0) };
}

/** With the app's OAuth client set, GitHub itself says which installations the signed-in GitHub user may use. */
export const oauthConfigured = () => !!(process.env.GITHUB_APP_CLIENT_ID && process.env.GITHUB_APP_CLIENT_SECRET);
export async function userOwnsInstallation(code: string, installationId: string): Promise<boolean> {
  const r = await fetch("https://github.com/login/oauth/access_token", { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ client_id: process.env.GITHUB_APP_CLIENT_ID, client_secret: process.env.GITHUB_APP_CLIENT_SECRET, code }), cache: "no-store", signal: AbortSignal.timeout(15000) });
  const token = ((await r.json().catch(() => ({}))) as { access_token?: string }).access_token;
  if (!token) return false;
  for (let page = 1; page <= 10; page++) {
    const j = await gh<{ installations: { id: number }[] }>(`/user/installations?per_page=100&page=${page}`, token);
    if (j.installations.some((x) => String(x.id) === installationId)) return true;
    if (j.installations.length < 100) return false;
  }
  return false;
}

const sha256 = async (v: string) => createHash("sha256").update(v).digest("hex");

/** Walks a .tar.gz stream file by file. Files that are skipped or too big are never kept in memory. */
async function* tarFiles(gz: ReadableStream<Uint8Array>, want: (path: string, size: number) => boolean): AsyncGenerator<{ path: string; data: Buffer | null }> {
  const src = Readable.fromWeb(gz as import("node:stream/web").ReadableStream);
  const un = createGunzip();
  src.on("error", (e) => un.destroy(e));
  const it = src.pipe(un)[Symbol.asyncIterator]();
  let buf: Buffer[] = [], have = 0;
  const pull = async () => { const r = await it.next(); if (r.done) return false; buf.push(r.value as Buffer); have += (r.value as Buffer).length; return true; };
  const take = async (n: number, keep: boolean): Promise<Buffer | null> => {
    const parts: Buffer[] = []; let left = n;
    while (left > 0) {
      if (!have && !(await pull())) return null;
      const b = buf[0], k = Math.min(left, b.length);
      if (keep) parts.push(b.subarray(0, k));
      if (k === b.length) buf.shift(); else buf[0] = b.subarray(k);
      have -= k; left -= k;
    }
    return keep ? Buffer.concat(parts) : Buffer.alloc(0);
  };
  const str = (b: Buffer, a: number, z: number) => b.subarray(a, z).toString("utf8").replace(/\0[\s\S]*$/, "");
  let longName: string | null = null;
  try {
    for (;;) {
      const h = await take(512, true);
      if (!h || h.every((x) => x === 0)) return;
      const size = parseInt(str(h, 124, 136).trim() || "0", 8), type = String.fromCharCode(h[156]), pad = (512 - (size % 512)) % 512;
      if (type === "x" || type === "L") {
        const t = (await take(size, true))?.toString("utf8") ?? ""; await take(pad, false);
        longName = type === "L" ? t.replace(/\0+$/, "") : /(?:^|\n)\d+ path=([^\n]*)\n/.exec(t)?.[1] ?? longName;
        continue;
      }
      const prefix = str(h, 345, 500);
      const path = (longName ?? (prefix ? `${prefix}/` : "") + str(h, 0, 100)).replace(/^[^/]+\//, ""); // GitHub puts everything in one folder
      longName = null;
      const isFile = type === "0" || type === "\0", keep = isFile && want(path, size);
      const data = await take(size, keep); await take(pad, false);
      if (isFile) yield { path, data: keep ? data : null };
    }
  } finally { src.destroy(); un.destroy(); }
}

export interface RepoScan { sha: string; private: boolean; files: number; commits: number; complete: boolean; filesComplete: boolean; skipped: number; notes: string[]; findings: Finding[] }

const merge = (into: Map<string, Finding>, found: Finding[]) => {
  for (const f of found) {
    const g = into.get(f.fingerprint);
    if (g) { g.locations.push(...f.locations); g.public ||= f.public; g.hardcoded ||= f.hardcoded; } else into.set(f.fingerprint, f);
  }
};

/** Runs `work` over the items, `n` at a time, until the deadline. Returns how many were never started. */
async function pool<T>(items: T[], n: number, until: number, work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (next < items.length && Date.now() <= until) await work(items[next++]); }));
  return items.length - next;
}

/** Keys added by these commits (only the added lines are read). */
async function scanCommits(fullName: string, shas: string[], token: string, until: number, into: Map<string, Finding>, hash: (v: string) => Promise<string>) {
  type Change = { filename: string; commit: string; at?: string; text?: string; blob?: string };
  const perCommit: Change[][] = shas.map(() => []);
  let read = 0, unread = 0;
  const unstarted = await pool(shas.map((sha, i) => ({ sha, i })), 8, until, async ({ sha, i }) => {
    const c = await gh<{ commit?: { committer?: { date?: string } }; files?: { filename: string; sha?: string; patch?: string; status?: string; changes?: number }[] }>(`/repos/${fullName}/commits/${sha}`, token);
    read++;
    for (const f of c.files ?? []) {
      if (SKIP.test(f.filename) || f.status === "removed") continue;
      const change = { filename: f.filename, commit: sha, at: c.commit?.committer?.date };
      if (f.patch) perCommit[i].push({ ...change, text: f.patch.split("\n").filter((l) => l[0] === "+").map((l) => l.slice(1)).join("\n") });
      else if (f.changes) { if (f.sha) perCommit[i].push({ ...change, blob: f.sha }); else unread++; } // GitHub leaves out very large diffs
    }
  });
  const add = async (c: Change, text: string) => {
    if (!text) return;
    const found = await scanText(text, `${fullName}:${c.filename}`, hash);
    for (const x of found) for (const l of x.locations) { l.inHistory = true; l.line = 0; l.commitSha = c.commit; l.committedAt = c.at; }
    merge(into, found);
  };
  const changes = perCommit.flat(); // newest commit first
  for (const c of changes) if (c.text !== undefined) await add(c, c.text);
  // For the changes GitHub left out, read that version of the file: each version once, and only lines no newer version already had.
  const wanted = new Map<string, Change>();
  for (const c of changes) if (c.blob && !wanted.has(c.blob)) wanted.set(c.blob, c);
  const list = [...wanted.values()], checked = new Set<string>();
  unread += Math.max(0, list.length - MAX_HISTORY_FILES);
  const missed = await pool(list.slice(0, MAX_HISTORY_FILES), 12, until, async (c) => {
    const b = await gh<{ size?: number; content?: string }>(`/repos/${fullName}/git/blobs/${c.blob}`, token);
    if ((b.size ?? 0) > MAX_BYTES || (b.size && !b.content)) { unread++; return; }
    const bytes = Buffer.from(b.content ?? "", "base64");
    if (bytes.subarray(0, 8000).includes(0)) return; // binary
    const fresh = bytes.toString("utf8").split("\n").filter((l) => { const k = `${c.filename}\n${l}`; if (checked.has(k)) return false; checked.add(k); return true; });
    await add(c, fresh.join("\n"));
  });
  return { read, unread: unread + missed, late: unstarted > 0 || missed > 0 };
}

/**
 * Reads the default branch's files (streamed, in memory) and the added lines of recent commits, scans them with the same rules as the
 * scanner, and keeps only fingerprints and locations. A key deleted from the files is still readable in history, so it is still reported.
 * `commits`: only these commits' history (a push); otherwise the latest FIRST_COMMITS. `files: false` skips the current files.
 */
export async function scanRepo(installationId: string, fullName: string, o: { commits?: string[]; files?: boolean; values?: Map<string, string> } = {}): Promise<RepoScan> {
  const until = Date.now() + BUDGET_MS;
  // Only for the opt-in live check: the caller's map holds values in memory until it has asked the provider, then clears it.
  const hash = async (v: string) => { const h = await sha256(v); o.values?.set(h, v); return h; };
  const token = await installationToken(installationId);
  const repo = await gh<{ default_branch: string; private: boolean }>(`/repos/${fullName}`, token);
  const empty: RepoScan = { sha: "", private: repo.private, files: 0, commits: 0, complete: true, filesComplete: true, skipped: 0, notes: [], findings: [] };
  const list: string[] = []; let late = false, older = false;
  if (o.commits) list.push(...o.commits);
  else for (let page = 1; page <= FIRST_COMMITS / 100; page++) {
    const r = await gh<{ sha: string }[]>(`/repos/${fullName}/commits?sha=${encodeURIComponent(repo.default_branch)}&per_page=100&page=${page}`, token).catch((e) => { if (page === 1 && e instanceof HttpError && e.status === 409) return []; throw e; }); // 409: an empty repo
    list.push(...r.map((c) => c.sha));
    if (r.length < 100) break;
    if (page === FIRST_COMMITS / 100) older = true;
  }
  if (!o.commits && !list.length) return empty;
  const now = new Map<string, Finding>(); let files = 0, skipped = 0, total = 0, filesComplete = o.files !== false;
  let sha = o.commits ? "" : list[0];
  if (o.files !== false) {
    if (!sha) sha = (await gh<{ sha: string }>(`/repos/${fullName}/commits/${encodeURIComponent(repo.default_branch)}`, token)).sha;
    const r = await fetch(`${API}/repos/${fullName}/tarball/${sha}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, cache: "no-store", signal: AbortSignal.timeout(BUDGET_MS) });
    if (!r.ok || !r.body) throw new HttpError(502, "GitHub is unavailable right now. Please try again.");
    for await (const f of tarFiles(r.body, (path, size) => { if (SKIP.test(path)) return false; if (size > MAX_BYTES) { skipped++; return false; } return true; })) {
      if (Date.now() > until - 10_000 || total > MAX_TOTAL) { late = true; filesComplete = false; break; }
      if (!f.data) continue;
      total += f.data.length;
      if (f.data.subarray(0, 8000).includes(0)) continue; // binary
      files++;
      merge(now, await scanText(f.data.toString("utf8"), `${fullName}:${f.path}`, hash));
    }
  }
  const past = new Map<string, Finding>();
  const h = await scanCommits(fullName, list, token, until, past, hash);
  for (const f of past.values()) {
    const g = now.get(f.fingerprint);
    if (!g) { f.locations = f.locations.filter((l, i) => f.locations.findIndex((x) => x.source === l.source && x.variable === l.variable) === i); now.set(f.fingerprint, f); }
    else for (const l of g.locations) { const c = f.locations.find((x) => x.source === l.source); if (c) { l.commitSha = c.commitSha; l.committedAt = c.committedAt; } }
  }
  const findings = [...now.values()];
  for (const f of findings) { if (f.provider === "google") continue; f.committed = true; f.publicRepo = !repo.private; }
  const notes: string[] = [];
  if (late || h.late) notes.push(`This repo is very large, so the check stopped early: ${files} files and ${h.read} commits were read.`);
  else if (older) notes.push(`Only the latest ${FIRST_COMMITS} commits were read. Older history was not checked.`);
  if (skipped) notes.push(`${skipped} file${skipped === 1 ? "" : "s"} over 3 MB ${skipped === 1 ? "was" : "were"} skipped.`);
  if (h.unread) notes.push(`${h.unread} older file version${h.unread === 1 ? "" : "s"} in the history could not be read.`);
  return { sha, private: repo.private, files, commits: h.read, notes, complete: !notes.length, filesComplete: filesComplete && skipped === 0, skipped, findings };
}
