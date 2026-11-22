// GitHub App access for reading a customer's repos. Read-only: the app asks for Contents only.
// Settings (Vercel): GITHUB_APP_ID and GITHUB_APP_SLUG (Config), GITHUB_APP_PRIVATE_KEY (Secret).
import { createHash, createSign } from "node:crypto";
import { HttpError } from "./http";
import { scanText, type Finding } from "./core/detect";

export const githubConfigured = () => !!(process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY && process.env.GITHUB_APP_SLUG);
export const appSlug = () => process.env.GITHUB_APP_SLUG ?? "";

const API = "https://api.github.com";
const MAX_FILES = 400;
const MAX_BYTES = 200_000;
const SKIP = /(^|\/)(node_modules|\.git|dist|build|\.next|vendor)\/|\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp4|mov|wasm|lock)$|package-lock\.json$|pnpm-lock\.yaml$/i;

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
  if (r.status === 404 || r.status === 403) throw new HttpError(404, "GitHub did not allow that. Check the repo is included in the app's access.");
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
  const j = await gh<{ repositories: { full_name: string; default_branch: string; private: boolean }[] }>("/installation/repositories?per_page=100", token);
  return j.repositories.map((r) => ({ fullName: r.full_name, defaultBranch: r.default_branch, private: r.private }));
}

const sha256 = async (v: string) => createHash("sha256").update(v).digest("hex");

/**
 * Reads the repo's current files in memory, scans them with the same rules as the scanner, and keeps only
 * fingerprints and locations. Source text is dropped as soon as it has been scanned.
 */
export async function scanRepo(installationId: string, fullName: string): Promise<{ files: number; truncated: boolean; findings: Finding[] }> {
  const token = await installationToken(installationId);
  const repo = await gh<{ default_branch: string }>(`/repos/${fullName}`, token);
  const tree = await gh<{ tree: { path: string; type: string; sha: string; size?: number }[]; truncated: boolean }>(`/repos/${fullName}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`, token);
  const files = tree.tree.filter((e) => e.type === "blob" && (e.size ?? 0) <= MAX_BYTES && !SKIP.test(e.path)).slice(0, MAX_FILES);
  const merged = new Map<string, Finding>();
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(files.slice(i, i + 6).map(async (f) => {
      const blob = await gh<{ content?: string; encoding?: string }>(`/repos/${fullName}/git/blobs/${f.sha}`, token);
      if (blob.encoding !== "base64" || !blob.content) return;
      const text = Buffer.from(blob.content, "base64").toString("utf8");
      if (text.includes("\u0000")) return; // binary
      for (const found of await scanText(text, `${fullName}:${f.path}`, sha256)) {
        const g = merged.get(found.fingerprint);
        if (g) { g.locations.push(...found.locations); g.public ||= found.public; g.hardcoded ||= found.hardcoded; } else merged.set(found.fingerprint, found);
      }
    }));
  }
  return { files: files.length, truncated: tree.truncated || tree.tree.length > files.length, findings: [...merged.values()] };
}
