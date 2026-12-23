import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fakeKey } from "./fake-github";

const URL_ = process.env.TEST_DATABASE_URL, skip = !URL_ && "set TEST_DATABASE_URL to run";
if (URL_) process.env.DATABASE_URL = URL_;
const sha = (v: string) => createHash("sha256").update(v).digest("hex"), ORG = "mcp1", OTHER = "mcp2";
const CLI = new URL("../packages/cli/keyshift.mjs", import.meta.url).pathname;
const groq = fakeKey("gsk_", 52), claude = fakeKey("sk-ant-api03-", 95), fresh = fakeKey("gsk_", 52), proj = mkdtempSync(join(tmpdir(), "ks-mcp-"));
let db: typeof import("../src/lib/db").db, srv: http.Server, base = "", rw = "", ro = "", all = "";
let agents: typeof import("../src/app/api/agents/route");
const kids: ChildProcess[] = [];
const as = async (org: string, body: unknown, method = "POST") => { process.env.KEYSHIFT_DEV_USER = org; return (agents as unknown as Record<string, (r: Request) => Promise<Response>>)[method](new Request("https://x/", { method, body: method === "GET" ? undefined : JSON.stringify(body) })); };

before(async () => {
  if (skip) return;
  ({ db } = await import("../src/lib/db")); agents = await import("../src/app/api/agents/route");
  const mcp = await import("../src/app/api/mcp/route"), { addKeys, parseNewKey } = await import("../src/lib/inventory"), { sha256 } = await import("../src/lib/secret-box"), { agentFrom } = await import("../src/lib/agent-token");
  await db.org.deleteMany({ where: { id: { in: [ORG, OTHER] } } });
  await db.org.create({ data: { id: ORG, plan: "startup" } });
  rw = (await (await as(ORG, { name: "Claude Code", canWrite: true })).json()).token; ro = (await (await as(ORG, { name: "Cursor" })).json()).token;
  await as(OTHER, { name: "x" }); await db.key.create({ data: { orgId: OTHER, provider: "openai", isAI: true, fingerprint: sha("o"), last4: "zzzz", label: "THEIRS", rotationDays: 30 } });
  srv = http.createServer((q, s) => { let b = ""; q.on("data", (c) => (b += c)); q.on("end", async () => {
    let r: Response;
    if (q.url === "/api/mcp") r = await mcp.POST(new Request("https://x/api/mcp", { method: "POST", headers: { authorization: q.headers.authorization ?? "" }, body: b }));
    else { const a = await agentFrom((q.headers.authorization ?? "").slice(7)); assert.equal(a.orgId, ORG); void sha256; r = Response.json(await addKeys(a.orgId, JSON.parse(b).keys.map(parseNewKey), undefined, a.actor)); } // the ingest route, without Next's after()
    const t = await r.text(); all += b + t; s.statusCode = r.status; s.end(t); }); });
  await new Promise<void>((ok) => srv.listen(0, ok)); base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  writeFileSync(join(proj, ".env"), `NEXT_PUBLIC_GROQ_API_KEY=${groq}\nANTHROPIC_API_KEY=${claude}\n`);
  chmodSync(join(proj, ".env"), 0o600); execFileSync("git", ["init", "-q"], { cwd: proj }); execFileSync("git", ["add", ".env"], { cwd: proj });
});
after(async () => { kids.forEach((k) => k.kill()); if (skip) return; srv.close(); delete process.env.KEYSHIFT_DEV_USER; await db.org.deleteMany({ where: { id: { in: [ORG, OTHER] } } }); });

function agent(token?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, KEYSHIFT_URL: base }; if (token) env.KEYSHIFT_TOKEN = token; else delete env.KEYSHIFT_TOKEN;
  const c = spawn(process.execPath, [CLI, "mcp"], { cwd: proj, env, stdio: ["pipe", "pipe", "pipe"] }); kids.push(c);
  const wait = new Map<number, (v: never) => void>(); let n = 0;
  createInterface({ input: c.stdout! }).on("line", (l) => { all += l; const m = JSON.parse(l); wait.get(m.id)?.(m as never); }); c.stderr!.on("data", (d) => (all += d));
  const send = (method: string, params?: unknown) => new Promise<{ result: never; error?: { code: number } }>((ok) => { wait.set(++n, ok as never); c.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  return { c, send, call: async (name: string, args = {}) => { const r = (await send("tools/call", { name, arguments: args })).result as { isError?: boolean; content: { text: string }[] }; const t = r.content[0].text; let v; try { v = JSON.parse(t); } catch { v = t; } return { err: !!r.isError, v }; } };
}
const values = [groq, claude, fresh];

test("without a workspace the agent can still scan, offline, and never sees a value", { skip }, async () => {
  const a = agent(), i = (await a.send("initialize", { protocolVersion: "2025-06-18", capabilities: {} })).result as { protocolVersion: string; instructions: string };
  assert.equal(i.protocolVersion, "2025-06-18"); assert.match(i.instructions, /never print one/);
  assert.deepEqual(((await a.send("tools/list")).result as { tools: { name: string }[] }).tools.map((t) => t.name), ["scan_project"]);
  const { v } = await a.call("scan_project"); assert.equal(v.found, 2);
  assert.deepEqual(v.keys[0], { variable: "NEXT_PUBLIC_GROQ_API_KEY", provider: "Groq", ends_in: groq.slice(-4), file: ".env", line: 1, problems: ["tracked in git", "public prefix"] });
  assert.match((await a.call("scan_project", { track: true })).v.tracked, /Not tracked/); assert.ok((await a.call("list_keys")).err);
  assert.equal((await a.send("nope")).error?.code, -32601);
});
test("a whole rotation: scan, track, read the steps, tick them, swap the key, record it", { skip }, async () => {
  const a = agent(rw); await a.send("initialize", { protocolVersion: "1999-01-01" });
  assert.equal(((await a.send("tools/list")).result as { tools: { name: string; inputSchema: { properties: object } }[] }).tools.find((t) => t.name === "mark_rotated")!.inputSchema.properties.hasOwnProperty("new_fingerprint"), false);
  assert.deepEqual((await a.call("scan_project", { track: true })).v.tracked, { new: 2, already_tracked: 0 });
  const l = (await a.call("list_keys", { filter: "exposed" })).v; assert.equal(l.tracked, 2); const g = l.keys[0]; assert.equal(g.exposed, "in the browser"); assert.equal(g.ends_in, groq.slice(-4));
  const d = (await a.call("get_key", { id: g.id })).v; assert.ok(d.rotation_steps.some((s: { step: string }) => s.step === "unprefix")); assert.equal(d.places[0].variable, "NEXT_PUBLIC_GROQ_API_KEY");
  assert.ok(!(await a.call("set_rotation_step", { id: g.id, step: "create" })).v.steps_left.includes("create")); assert.ok((await a.call("set_rotation_step", { id: g.id, step: "made-up" })).err);
  assert.ok((await a.call("mark_rotated", { id: g.id, old_key_revoked: false })).err, "not before the old key is revoked");
  writeFileSync(join(proj, ".env.local"), `GROQ_API_KEY=${fresh}\n`);
  assert.equal((await a.call("mark_rotated", { id: g.id, old_key_revoked: true, new_key_file: ".env.local", variable: "GROQ_API_KEY" })).v.recorded, true);
  const k = await db.key.findUniqueOrThrow({ where: { id: g.id }, include: { rotations: true } }); assert.equal(k.fingerprint, sha(fresh)); assert.equal(k.last4, fresh.slice(-4), "shows the new key's last 4"); assert.match(k.rotations[0].rotatedBy ?? "", /via Claude Code/);
  assert.ok((await a.call("list_reach")).v.runtimes.length); assert.deepEqual((await a.call("list_repos")).v.repos, []);
});
test("a read-only agent cannot change anything, nobody reaches another workspace, and a pasted key is refused", { skip }, async () => {
  const a = agent(ro), { keys } = (await a.call("list_keys")).v, theirs = await db.key.findFirstOrThrow({ where: { orgId: OTHER } });
  assert.ok(!JSON.stringify(keys).includes("THEIRS")); assert.ok((await a.call("get_key", { id: theirs.id })).err);
  for (const [n, x] of [["set_rotation_step", { step: "create" }], ["mark_rotated", { old_key_revoked: true }]] as const) assert.match((await a.call(n, { id: keys[0].id, ...x })).v, /only read/);
  const leak = fakeKey("sk-proj-", 120), before = all.length, r = await fetch(base + "/api/mcp", { method: "POST", headers: { authorization: "Bearer " + ro }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_reach", arguments: { name: leak } } }) }); const t = await r.text();
  assert.match(t, /never accepts key values/); assert.ok(!t.includes(leak)); assert.ok(before);
});
test("removing an agent cuts it off; bad tokens fail; the token itself is not stored", { skip }, async () => {
  const { agents: list } = await (await as(ORG, null, "GET")).json(); assert.equal(list.length, 2); assert.ok(!JSON.stringify(list).includes("ksm_"));
  assert.ok(!JSON.stringify(await db.agentToken.findMany()).includes(ro));
  const go = (t: string) => fetch(base + "/api/mcp", { method: "POST", headers: { authorization: "Bearer " + t }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' }).then((r) => r.status);
  assert.equal(await go(ro), 200); assert.equal((await as(OTHER, { id: list[1].id }, "DELETE")).status, 404); assert.equal((await as(ORG, { id: list[1].id }, "DELETE")).status, 200);
  assert.equal(await go(ro), 401); assert.equal(await go("ksm_" + "x".repeat(32)), 401); assert.equal(await go(""), 401);
});
test("no key value appeared anywhere: agent, wire, database or log", { skip }, async () => {
  const stored = JSON.stringify([await db.key.findMany({ where: { orgId: ORG }, include: { locations: true, rotations: true } }), await db.auditEvent.findMany({ where: { orgId: ORG } })], (_, v) => (typeof v === "bigint" ? String(v) : v));
  for (const v of values) { assert.ok(!all.includes(v)); assert.ok(!stored.includes(v)); }
});
