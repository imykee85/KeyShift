import test, { before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { FakeGithub, fakeKey } from "./fake-github";
import { probeFor, readAnswer } from "../src/lib/live-check";
import { DETECTORS } from "../src/lib/core/detect";

test("answers are read strictly: real rejections as seen on 23 Dec 2026, and nothing else, count as dead", () => {
  const dead: [number, string][] = [[401, '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'], [400, '{"error":{"code":400,"details":[{"reason":"API_KEY_INVALID"}]}}'], [400, '{"detail":{"code":"invalid_api_key"}}'], [400, '{"code":"invalid-argument","error":"Incorrect API key provided."}'], [401, '{"error":{"message":"User not found.","code":401}}'], [401, '{"error":"Invalid username or password."}'], [401, '{"title":"Unauthenticated","detail":"You did not pass a valid authentication token"}']];
  for (const [s, b] of dead) assert.equal(readAnswer(s, b), "dead", b);
  assert.equal(readAnswer(200, ""), "live");
  assert.equal(readAnswer(403, "You have insufficient permissions for this operation. Missing scopes: api.model.read"), "live");
  assert.equal(readAnswer(401, '{"detail":{"status":"missing_permissions"}}'), "live");
  for (const [s, b] of [[429, "rate"], [500, ""], [403, "Country, region not supported"], [401, "ip_not_authorized"], [302, ""], [400, "bad request"], [404, ""]] as [number, string][]) assert.equal(readAnswer(s, b), null, `${s} ${b}`);
});
test("a key is only ever put in a header, and made-up keys have the right shape", () => {
  for (const p of ["openai", "anthropic", "gemini", "openrouter", "groq", "xai", "replicate", "huggingface", "together", "fireworks", "perplexity", "elevenlabs", "deepseek", "mistral", "cohere", "stability", "stripe", "github"]) {
    const k = "SENTINEL" + "z9".repeat(20), a = probeFor(p, k)!;
    assert.ok(!a.url.includes("SENTINEL") && JSON.stringify(a.headers).includes(k) && a.url.startsWith("https://"), p);
    const d = DETECTORS.filter((x) => x.provider === p && !x.generic); if (d.length) assert.ok(d.some((x) => { x.pattern.lastIndex = 0; return x.pattern.test(a.fake); }), p);
  }
  for (const p of ["aws", "database", "supabase", "fal"]) assert.equal(probeFor(p, "x"), null);
});

const URL_ = process.env.TEST_DATABASE_URL, skip = !URL_ && "set TEST_DATABASE_URL to run";
if (URL_) process.env.DATABASE_URL = URL_;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
let db: typeof import("../src/lib/db").db, rw: typeof import("../src/lib/repo-watch"), inv: typeof import("../src/lib/inventory"), al: typeof import("../src/lib/alerts"), lc: typeof import("../src/lib/live-check"), gh: FakeGithub;
let works: Set<string>, asked: string[], sayYes: boolean, mails: string[];
const ORG = "live1";
before(async () => { if (skip) return; ({ db } = await import("../src/lib/db")); rw = await import("../src/lib/repo-watch"); inv = await import("../src/lib/inventory"); al = await import("../src/lib/alerts"); lc = await import("../src/lib/live-check"); process.env.RESEND_API_KEY = "re_test"; });
beforeEach(async () => {
  if (skip) return;
  await db.org.deleteMany({ where: { id: ORG } }); await db.org.create({ data: { id: ORG, plan: "startup", alertEmail: "a@acme.test", liveCheck: true } });
  gh = new FakeGithub(); works = new Set(); asked = []; sayYes = false; mails = [];
  const answer = gh.answer.bind(gh);
  gh.answer = async (u, i) => {
    if (u.includes("api.resend.com")) { mails.push(JSON.parse(String(i?.body)).text); return new Response("{}"); }
    if (u.includes("api.github.com") && !u.includes("rate_limit")) return answer(u, i);
    const h = i?.headers as Record<string, string>, k = h.Authorization?.slice(7) ?? h["x-api-key"] ?? h["x-goog-api-key"] ?? h["xi-api-key"];
    asked.push(k); return works.has(k) || sayYes ? new Response("{}") : new Response('{"error":{"code":"invalid_api_key"}}', { status: 401 });
  };
});
afterEach(() => { if (!skip) gh.close(); });
after(async () => { if (!skip) await db.org.deleteMany({ where: { id: ORG } }); });
const env = (k: string, v: string) => ({ ".env": `${k}=${v}\n` });

test("off by default: no provider is ever asked", { skip }, async () => {
  await db.org.delete({ where: { id: ORG } }); const o = await db.org.create({ data: { id: ORG } }); assert.equal(o.liveCheck, false);
  gh.commit(env("GROQ_API_KEY", fakeKey("gsk_", 52))); await rw.scanAndTrack(ORG, "42", "acme/shop", "M"); assert.deepEqual(asked, []);
});
test("a working key is Critical and says so; a dead one stops being a worry; neither value is stored", { skip }, async () => {
  const on = fakeKey("gsk_", 52), off = fakeKey("sk-ant-api03-", 95); works.add(on);
  gh.commit({ ".env": `GROQ_API_KEY=${on}\nANTHROPIC_API_KEY=${off}\n` }); const r = await rw.scanAndTrack(ORG, "42", "acme/shop", "M");
  const by = Object.fromEntries((await inv.listKeys(ORG)).map((k) => [k.provider, k]));
  assert.equal(by.groq.live, "live"); assert.equal(by.groq.risk.level, "Critical"); assert.match(by.groq.risk.reasons[0], /still works/);
  assert.equal(by.anthropic.live, "dead"); assert.equal(by.anthropic.risk.score, 0); assert.equal(by.anthropic.committed, false);
  await al.runOrg(ORG, new Date(), { digest: false }); assert.equal(mails.length, 1); assert.match(mails[0], /it still works at Groq/);
  const all = JSON.stringify([r, await db.key.findMany({ where: { orgId: ORG }, include: { locations: true } }), await db.alert.findMany({ where: { orgId: ORG } }), await db.auditEvent.findMany({ where: { orgId: ORG } }), mails], (_, v) => (typeof v === "bigint" ? String(v) : v));
  for (const v of [on, off]) assert.ok(!all.includes(v));
  const n = asked.length; await rw.scanAndTrack(ORG, "42", "acme/shop", "M"); assert.equal(asked.length, n, "not asked again the same day");
});
test("a provider address that says yes to everyone never produces 'still works'", { skip }, async () => {
  sayYes = true; assert.equal(await lc.checkLive("together", fakeKey("tgp_v1_", 43)), null); assert.equal(asked.length, 2);
});
test("an unnamed sk- key refused by OpenAI is not called dead", { skip }, async () => { assert.equal(await lc.checkLive("openai", fakeKey("sk-", 48)), null); });
test("marked rotated but the old key still works: one alert", { skip }, async () => {
  const v = fakeKey("r8_", 37); works.add(v); gh.commit(env("REPLICATE_API_TOKEN", v)); await rw.scanAndTrack(ORG, "42", "acme/shop", "M");
  const [k] = await inv.listKeys(ORG); await inv.markRotated(ORG, [k.id], "M", "manual", sha("new")); await rw.recheckRepos(); await rw.recheckRepos();
  assert.equal(mails.length, 1); assert.match(mails[0], /marked rotated, but the old key .* still works/); assert.equal((await inv.listKeys(ORG))[0].live, null);
});
test("a Firebase web key that Gemini accepts is an exposed Gemini key", { skip }, async () => {
  const v = fakeKey("AIza", 35); works.add(v); gh.commit({ "fb.ts": `const c = { apiKey: "${v}",\n authDomain: "x.firebaseapp.com" }` }); await rw.scanAndTrack(ORG, "42", "acme/shop", "M");
  const [k] = await inv.listKeys(ORG); assert.equal(k.provider, "gemini"); assert.ok(k.public && k.live === "live");
});
test("daily limit holds under simultaneous requests and resets the next day", { skip }, async () => {
  await db.org.update({ where: { id: ORG }, data: { plan: "free" } });
  const got = await Promise.all(Array.from({ length: 8 }, () => lc.allowance(ORG, 5))); assert.equal(got.reduce((a, b) => a + b, 0), 20);
  assert.equal(await lc.allowance(ORG, 5, new Date(Date.now() + 86400000)), 5);
});
test("the scan screen's check needs the tick, and answers by fingerprint only", { skip }, async () => {
  process.env.KEYSHIFT_DEV_USER = ORG; const { POST } = await import("../src/app/api/live-check/route"); const v = fakeKey("xai-", 80); works.add(v);
  const send = (b: unknown) => POST(new Request("https://x/api/live-check", { method: "POST", body: JSON.stringify(b) }));
  assert.equal((await send({ keys: [{ provider: "xai", value: v }] })).status, 400); assert.equal(asked.length, 0);
  const t = await (await send({ consent: true, keys: [{ provider: "xai", value: v }] })).text(); assert.deepEqual(JSON.parse(t).results, { [sha(v)]: "live" }); assert.ok(!t.includes(v)); delete process.env.KEYSHIFT_DEV_USER;
});
