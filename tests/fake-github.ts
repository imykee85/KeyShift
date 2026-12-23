// A stand-in for the GitHub API, answering from a real git repository on disk (real tarballs, real diffs).
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { generateKeyPairSync, randomBytes } from "node:crypto";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
Object.assign(process.env, { GITHUB_APP_ID: "123", GITHUB_APP_SLUG: "keyshift-repo-scan", GITHUB_APP_PRIVATE_KEY: privateKey });

/** Random, correctly shaped, never issued by anyone. */
export const fakeKey = (prefix: string, n = 48) => { let s = ""; while (s.length < n) s += randomBytes(64).toString("base64").replace(/[^A-Za-z0-9]/g, ""); return prefix + s.slice(0, n); };

export class FakeGithub {
  dir = mkdtempSync(join(tmpdir(), "ks-repo-")); private = true; name = "acme/shop"; seen: string[] = []; changedAt = new Date().toISOString(); down = false; owned = ["42"]; noPatch = false; // like GitHub for large diffs
  real = globalThis.fetch;
  git(...a: string[]) { return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: this.dir, maxBuffer: 5e7 }); }
  constructor() { this.git("init", "-q", "-b", "main"); globalThis.fetch = ((u: string | URL, i?: RequestInit) => this.answer(String(u), i)) as typeof fetch; }
  commit(files: Record<string, string | null>, msg = "c") {
    for (const [p, v] of Object.entries(files)) { const f = join(this.dir, p); if (v === null) rmSync(f); else { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, v); } }
    this.git("add", "-A", "-f"); this.git("commit", "-q", "-m", msg); return this.head();
  }
  head() { return this.git("rev-parse", "HEAD").toString().trim(); }
  close() { globalThis.fetch = this.real; rmSync(this.dir, { recursive: true, force: true }); }
  async answer(u: string, i?: RequestInit): Promise<Response> {
    this.seen.push(u);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.includes("/login/oauth/access_token")) return json(JSON.parse(String(i?.body)).code === "good" ? { access_token: "ghu_x" } : { error: "bad" });
    if (u.includes("/user/installations")) return json({ installations: this.owned.map((id) => ({ id: Number(id) })) });
    if (this.down) return json({ message: "down" }, 500);
    const { pathname: p, searchParams: q } = new URL(u), r = `/repos/${this.name}`;
    if (p.endsWith("/access_tokens")) return json({ token: "ghs_test" });
    if (/^\/app\/installations\/\d+$/.test(p)) return json({ account: { login: "acme" }, created_at: this.changedAt, updated_at: this.changedAt });
    if (p === r) return json({ default_branch: "main", private: this.private });
    if (p === `${r}/commits`) { const all = this.git("log", "--format=%H", "main").toString().trim().split("\n"), n = Number(q.get("per_page")), pg = Number(q.get("page")); return json(all.slice((pg - 1) * n, pg * n).map((sha) => ({ sha }))); }
    const c = new RegExp(`^${r}/commits/(.+)$`).exec(p)?.[1];
    if (c) {
      const sha = this.git("rev-parse", c).toString().trim(), date = this.git("show", "-s", "--format=%cI", sha).toString().trim();
      const names = this.git("show", "--format=", "--name-status", sha).toString().trim().split("\n").filter(Boolean).map((l) => l.split("\t"));
      return json({ sha, commit: { committer: { date } }, files: names.map(([s, f]) => { const blob = s === "D" ? undefined : this.git("rev-parse", `${sha}:${f}`).toString().trim(); const d = this.git("show", "--format=", sha, "--", f).toString(), at = d.indexOf("\n@@"); return { filename: f, sha: blob, status: s === "D" ? "removed" : s === "A" ? "added" : "modified", changes: at < 0 ? 0 : 1, patch: at < 0 || this.noPatch ? undefined : d.slice(at + 1) }; }) });
    }
    const blob = new RegExp(`^${r}/git/blobs/([0-9a-f]+)$`).exec(p)?.[1];
    if (blob) { const b = this.git("cat-file", "blob", blob); return json({ size: b.length, content: b.toString("base64") }); }
    if (p.startsWith(`${r}/tarball/`)) return new Response(new Uint8Array(this.git("archive", "--format=tar.gz", "--prefix=acme-shop-abc/", p.split("/").pop()!)));
    return json({ message: "unexpected " + u }, 500);
  }
}
