// Addendum B B5-B9: the CLI against a fixture home and project, with the network blocked; --push sends only documented fields.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, chmodSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import http from "node:http";
import { createHash } from "node:crypto";
import { logic } from "./load-logic.mjs";

const CLI = new URL("../packages/cli/keyshift.mjs", import.meta.url).pathname;
const r = (c, n) => c.repeat(Math.ceil(n / c.length)).slice(0, n);
const K = { mcp: `sk-ant-api03-${r("Mc1Pq2", 40)}`, env: `sk-proj-${r("En3Vv4", 40)}`, shell: `gsk_${r("Sh5Ll6", 44)}` };

const home = mkdtempSync(join(tmpdir(), "ks-home-")), proj = mkdtempSync(join(tmpdir(), "ks-proj-"));
mkdirSync(join(home, ".cursor"));
writeFileSync(join(home, ".cursor/mcp.json"), JSON.stringify({ mcpServers: { a: { command: "x", env: { ANTHROPIC_API_KEY: K.mcp } }, b: { command: "y", env: { OPENAI_API_KEY: "${OPENAI_API_KEY}" } } } }, null, 2));
writeFileSync(join(home, ".zshrc"), `export GROQ_API_KEY=${K.shell}\n`); chmodSync(join(home, ".zshrc"), 0o644);
writeFileSync(join(proj, ".env"), `OPENAI_API_KEY=${K.env}\n`);
execFileSync("git", ["init", "-q"], { cwd: proj }); execFileSync("git", ["add", ".env"], { cwd: proj });
// Blocks every network path in the child process; the scan must still succeed.
const NONET = join(tmpdir(), "ks-nonet.mjs");
writeFileSync(NONET, `import net from "node:net"; const no = () => { throw new Error("network blocked"); }; net.Socket.prototype.connect = no; net.connect = no; net.createConnection = no; globalThis.fetch = no;`);
const run = (args, env = {}) => spawnSync(process.execPath, ["--import", NONET, CLI, ...args], { cwd: proj, env: { ...process.env, HOME: home, ...env }, encoding: "utf8" });

test("B5 finds the inline MCP key, the git-tracked .env and the world-readable shell profile, with tool, git and mode set", () => {
  const out = run(["scan", ".", "--json"]);
  assert.equal(out.status, 0, out.stderr);
  const f = JSON.parse(out.stdout).findings;
  const mcp = f.find((x) => x.provider === "anthropic"), env = f.find((x) => x.file === ".env"), sh = f.find((x) => x.provider === "groq");
  assert.ok(mcp && mcp.agentReadable && mcp.tool === "cursor");
  assert.ok(env && env.gitTracked === true);
  assert.ok(sh && sh.tool === "shell" && sh.fileMode === "0644" && sh.worldReadable);
});
test("B6 with the network blocked the scan succeeds and exits 0", () => {
  const out = run(["scan", "."]);
  assert.equal(out.status, 0, out.stderr); assert.match(out.stdout, /Nothing was sent anywhere/);
});
test("B7 no raw key in stdout, stderr or temp files", () => {
  const out = run(["scan", "."]), outJ = run(["scan", ".", "--json"]);
  const temps = readdirSync(tmpdir()).filter((n) => n.startsWith("keyshift")).map((n) => { try { return readFileSync(join(tmpdir(), n), "utf8"); } catch { return ""; } }).join("");
  for (const k of Object.values(K)) for (const t of [out.stdout, out.stderr, outJ.stdout, outJ.stderr, temps]) assert.ok(!t.includes(k) && !t.includes(k.slice(6, 20)));
});
test("B8 an indirect reference like ${OPENAI_API_KEY} is not reported", () => {
  const f = JSON.parse(run(["scan", ".", "--json"]).stdout).findings;
  assert.ok(!f.some((x) => x.file.includes("mcp.json") && x.provider === "openai"));
});
test("--push sends only the documented fields, with the token", async () => {
  let got;
  const srv = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { got = { auth: req.headers.authorization, path: req.url, body: JSON.parse(b) }; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ added: 3, updated: 0, leakMatches: 0 })); }); });
  await new Promise((ok) => srv.listen(0, ok));
  // Run the CLI asynchronously: a synchronous spawn would block this process's fake server and hang.
  const out = await new Promise((ok) => {
    const c = spawn(process.execPath, [CLI, "scan", ".", "--push"], { cwd: proj, env: { ...process.env, HOME: home, KEYSHIFT_TOKEN: "ksi_" + "t".repeat(30), KEYSHIFT_URL: `http://127.0.0.1:${srv.address().port}` } });
    let stderr = ""; c.stderr.on("data", (d) => (stderr += d)); c.stdout.resume();
    c.on("close", (status) => ok({ status, stderr }));
  });
  srv.close();
  assert.equal(out.status, 0, out.stderr);
  assert.equal(got.path, "/api/ingest/keys"); assert.equal(got.auth, "Bearer ksi_" + "t".repeat(30));
  const allowed = ["provider", "fingerprint", "prefix", "last4", "host", "ref", "varName", "exposure", "context", "runtimeRef", "tool", "agentReadable", "fileMode", "gitTracked"];
  for (const k of got.body.keys) assert.deepEqual(Object.keys(k).sort(), [...allowed].sort());
  const body = JSON.stringify(got.body);
  for (const k of Object.values(K)) assert.ok(!body.includes(k));
  assert.ok(got.body.keys.some((k) => k.fingerprint === createHash("sha256").update(K.env).digest("hex")));
});
test("the CLI's detection rules are the scanner's, verbatim", () => {
  const cli = readFileSync(CLI, "utf8"), html = readFileSync(new URL("../public/scanner.html", import.meta.url), "utf8");
  const a = html.split("/* ===== LOGIC-START (pure; unit-tested) ===== */")[1].split("/* ===== LOGIC-END ===== */")[0];
  assert.ok(cli.includes(a), "re-copy the LOGIC block from public/scanner.html into packages/cli/keyshift.mjs");
  assert.equal(typeof logic.scanText, "function");
});
test("B9 the package ships only its own files, with no dependencies or install scripts", () => {
  const pkg = JSON.parse(readFileSync(new URL("../packages/cli/package.json", import.meta.url), "utf8"));
  assert.ok(!pkg.dependencies && !pkg.scripts);
  const files = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json"], { cwd: new URL("../packages/cli/", import.meta.url).pathname, encoding: "utf8" }))[0].files.map((f) => f.path).sort();
  assert.deepEqual(files, ["LICENSE", "README.md", "keyshift.mjs", "package.json"]);
});

test("the download people run is exactly this code", () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-tgz-"));
  execFileSync("tar", ["xzf", new URL("../public/keyshift.tgz", import.meta.url).pathname, "-C", dir]);
  assert.equal(readFileSync(join(dir, "package/keyshift.mjs"), "utf8"), readFileSync(CLI, "utf8"), "run npm run pack:cli");
});
