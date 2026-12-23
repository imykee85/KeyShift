// The whole promise, end to end, on a real Postgres: connect, scan, track, watch pushes, alert, rotate, spend.
import test, { before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeGithub, fakeKey } from "./fake-github";

const URL_ = process.env.TEST_DATABASE_URL, skip = !URL_ && "set TEST_DATABASE_URL to run";
if (URL_) process.env.DATABASE_URL = URL_;
process.env.KEYSHIFT_SECRET_KEY = "test-secret-key-that-is-long-enough-1234"; process.env.RESEND_API_KEY = "re_test";
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
let db: typeof import("../src/lib/db").db, rw: typeof import("../src/lib/repo-watch"), inv: typeof import("../src/lib/inventory"), al: typeof import("../src/lib/alerts"), gh: FakeGithub;
let mails: { to: string[]; subject: string; text: string }[] = [];
const ORG = "track1", FREE = "track2";
before(async () => { if (skip) return; ({ db } = await import("../src/lib/db")); rw = await import("../src/lib/repo-watch"); inv = await import("../src/lib/inventory"); al = await import("../src/lib/alerts"); });
beforeEach(async () => {
  if (skip) return;
  await db.org.deleteMany({ where: { id: { in: [ORG, FREE] } } });
  await db.org.create({ data: { id: ORG, plan: "startup", alertEmail: "a@acme.test" } }); await db.org.create({ data: { id: FREE, alertEmail: "f@acme.test" } });
  gh = new FakeGithub(); mails = [];
  const answer = gh.answer.bind(gh);
  gh.answer = async (u, i) => { if (u.includes("api.resend.com")) { mails.push(JSON.parse(String(i?.body))); return new Response("{}"); } return answer(u, i); };
});
afterEach(() => { if (!skip) gh.close(); });
after(async () => { if (!skip) await db.org.deleteMany({ where: { id: { in: [ORG, FREE] } } }); });

test("a repo scan is saved: exact file, commit, risk and an alert by email, once", { skip }, async () => {
  const v = fakeKey("sk-ant-api03-", 95), c = gh.commit({ ".env": `ANTHROPIC_API_KEY=${v}\n` });
  const r = await rw.scanAndTrack(ORG, "42", "acme/shop", "Mike");
  assert.equal(r.added, 1); assert.equal(r.total, 1);
  const [k] = await inv.listKeys(ORG);
  assert.equal(k.fingerprint, sha(v)); assert.equal(k.locations[0].ref, "acme/shop:.env"); assert.equal(k.locations[0].commitSha, c);
  assert.ok(k.committed && k.risk.level !== "Healthy" && k.risk.reasons.includes("Tracked in git"));
  await al.runOrg(ORG, new Date(), { digest: false }); await al.runOrg(ORG, new Date(), { digest: false });
  assert.equal(mails.length, 1); assert.match(mails[0].text, /ANTHROPIC_API_KEY.*is committed to acme\/shop:\.env/); assert.ok(!mails[0].text.includes(v));
  assert.ok(!JSON.stringify(await db.key.findMany({ where: { orgId: ORG }, include: { locations: true } })).includes(v));
});

test("a push with a new key is tracked and alerted at once; deleting the file does not make it safe; rotating does", { skip }, async () => {
  gh.commit({ "a.ts": "export {}" }); await rw.scanAndTrack(ORG, "42", "acme/shop", "Mike");
  const v = fakeKey("sk-proj-", 120), c1 = gh.commit({ "a.ts": `const k = "${v}";` });
  await rw.onPush("42", "acme/shop", true, [c1]);
  let [k] = await inv.listKeys(ORG);
  assert.equal(k.fingerprint, sha(v)); assert.equal(mails.length, 1);
  const c2 = gh.commit({ "a.ts": "export {}" }); await rw.onPush("42", "acme/shop", true, [c2]);
  [k] = await inv.listKeys(ORG);
  assert.ok(k.locations[0].inHistory && k.risk.reasons.includes("Still readable in git history"));
  await assert.rejects(inv.markRotated(ORG, [k.id], "Mike", "manual", sha(v)), /same key as before/);
  await inv.markRotated(ORG, [k.id], "Mike", "manual", sha(fakeKey("sk-proj-", 120)));
  await rw.recheckRepos();
  const keys = await inv.listKeys(ORG);
  assert.equal(keys.length, 1, "the dead value in history is not reported again"); assert.ok(!keys[0].committed && !keys[0].hardcoded);
});

test("rotated without pasting the new key: the old value in the repo stops counting too", { skip }, async () => {
  gh.commit({ ".env": `GROQ_API_KEY=${fakeKey("gsk_", 52)}\n` }); await rw.scanAndTrack(ORG, "42", "acme/shop", "Mike");
  const [k] = await inv.listKeys(ORG); await inv.markRotated(ORG, [k.id], "Mike", "manual"); await rw.recheckRepos();
  const [after] = await inv.listKeys(ORG); assert.ok(!after.committed);
});

test("a push to a side branch is checked", { skip }, async () => {
  gh.commit({ a: "x" }); await rw.scanAndTrack(ORG, "42", "acme/shop", "Mike");
  gh.git("checkout", "-q", "-b", "feature"); const c = gh.commit({ "b.env": `XAI_API_KEY=${fakeKey("xai-", 80)}\n` });
  await rw.onPush("42", "acme/shop", false, [c]); assert.equal((await inv.listKeys(ORG)).length, 1); assert.equal(mails.length, 1);
});

test("public repo is Critical; a finding removed by the person stays removed", { skip }, async () => {
  gh.private = false; gh.commit({ ".env": `OPENAI_API_KEY=${fakeKey("sk-proj-", 120)}\n` }); await rw.scanAndTrack(ORG, "42", "acme/shop", "Mike");
  const [k] = await inv.listKeys(ORG); assert.equal(k.risk.level, "Critical"); assert.ok(k.risk.reasons.includes("In a public GitHub repo"));
  await inv.removeKey(ORG, k.id); await rw.recheckRepos(); assert.equal((await inv.listKeys(ORG)).length, 0);
});

test("free: tracks the 3 worst and says how many more there are; a failed check is shown, not hidden", { skip }, async () => {
  gh.commit({ ".env": Array.from({ length: 5 }, (_, i) => `K${i}_OPENAI_API_KEY=${fakeKey("sk-proj-", 120)}`).join("\n") });
  const r = await rw.scanAndTrack(FREE, "42", "acme/shop", "F"); assert.equal(r.keys.length, 3); assert.equal(r.locked, 2); assert.equal(r.total, 5);
  await rw.scanAndTrack(FREE, "42", "acme/shop", "F"); assert.equal((await inv.listKeys(FREE)).length, 3);
  gh.down = true; await rw.recheckRepos(); const w = await db.watchedRepo.findFirstOrThrow({ where: { orgId: FREE } });
  assert.ok(w.lastError); assert.equal(w.found, 5);
});

test("a key with no rotation date still gets its reminder", { skip }, async () => {
  await inv.addKeys(FREE, [{ provider: "openai", fingerprint: "b".repeat(64), prefix: "sk-proj", last4: "wxyz", host: "vercel", ref: "p", varName: "OPENAI_API_KEY" }]);
  await al.runOrg(FREE, new Date(Date.now() + 6 * 86400000), { digest: false }); assert.equal(mails.length, 0);
  await al.runOrg(FREE, new Date(Date.now() + 8 * 86400000), { digest: false }); assert.equal(mails.length, 1); assert.match(mails[0].text, /no rotation on record/);
});

test("webhook: only GitHub's signature is accepted, and an uninstall ends access", { skip }, async () => {
  process.env.GITHUB_WEBHOOK_SECRET = "hook";
  const { POST } = await import("../src/app/api/webhooks/github/route");
  const send = (event: string, b: unknown, secret = "hook") => { const raw = JSON.stringify(b); return POST(new Request("https://x/api", { method: "POST", body: raw, headers: { "x-github-event": event, "x-hub-signature-256": "sha256=" + createHmac("sha256", secret).update(raw).digest("hex") } })); };
  await db.githubInstall.create({ data: { orgId: ORG, installationId: "42", account: "acme" } });
  assert.equal((await send("installation", { action: "deleted", installation: { id: 42 } }, "wrong")).status, 401);
  assert.equal(await db.githubInstall.count({ where: { orgId: ORG } }), 1);
  assert.equal((await send("installation", { action: "deleted", installation: { id: 42 } })).status, 202);
  assert.equal(await db.githubInstall.count({ where: { orgId: ORG } }), 0);
});

test("someone else's GitHub connection cannot be claimed by its number", { skip }, async () => {
  process.env.KEYSHIFT_DEV_USER = FREE;
  const { GET } = await import("../src/app/api/github/callback/route"); const { NextRequest } = await import("next/server");
  const visit = async (q: string, cookie = "ks-gh=st") => new URL((await GET(new NextRequest(`https://usekeyshift.dev/api/github/callback?${q}`, { headers: { cookie } }))).headers.get("location")!);
  const has = () => db.githubInstall.count({ where: { orgId: FREE } });
  assert.match((await visit("installation_id=42", "")).search, /restart/);
  gh.changedAt = "2026-01-01T00:00:00Z"; assert.match((await visit("installation_id=42&state=st")).search, /denied/);
  gh.changedAt = new Date().toISOString(); await db.githubInstall.create({ data: { orgId: ORG, installationId: "42", account: "acme" } });
  assert.match((await visit("installation_id=42&state=st")).search, /denied/, "another workspace holds it"); assert.equal(await has(), 0);
  // With the app's sign-in set, GitHub decides.
  Object.assign(process.env, { GITHUB_APP_CLIENT_ID: "Iv1.x", GITHUB_APP_CLIENT_SECRET: "s" });
  assert.equal((await visit("installation_id=42&state=st")).host, "github.com");
  assert.match((await visit("code=good&state=st&installation_id=77")).search, /denied/); assert.equal(await has(), 0);
  assert.match((await visit("code=good&state=st", "ks-gh=st.42")).search, /connected/); assert.equal(await has(), 1);
  delete process.env.GITHUB_APP_CLIENT_ID; delete process.env.GITHUB_APP_CLIENT_SECRET; delete process.env.KEYSHIFT_DEV_USER;
});

test("spend runner: each key gets its own cost and cap, nothing is guessed", { skip }, async () => {
  const mock = join(mkdtempSync(join(tmpdir(), "ks-run-")), "m.mjs"), day = (n: number) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return new Date(d.getTime() - n * 86400000); };
  writeFileSync(mock, `globalThis.fetch = async (u, i) => { u = String(u); const j = (b) => new Response(JSON.stringify(b));
    if (u.includes('keyshift.test')) { console.log('BODY' + i.body); return j({ saved: 1 }); }
    if (u.includes('/projects?')) return j({ data: [{ id: 'p1' }], has_more: false });
    if (u.includes('/projects/p1/api_keys')) return j({ data: [{ id: 'k1', redacted_value: 'sk-proj-****AAAA', spend_limit: { threshold_amount: 5000 } }, { id: 'k2', redacted_value: 'sk-...BBBB', spend_limit: null }], has_more: false });
    if (u.includes('organization/costs')) { if (!u.includes('group_by=api_key_id')) throw new Error('not grouped'); return j({ data: [{ start_time: ${day(1).getTime() / 1000}, results: [{ api_key_id: 'k1', amount: { value: 12.5 } }, { api_key_id: 'k2', amount: { value: 3 } }, { api_key_id: null, amount: { value: 99 } }] }], has_more: false }); }
    if (u.includes('/api_keys?')) return j({ data: [{ id: 'a1', partial_key_hint: 'sk-ant-api03-R2D...igAA' }], has_more: false });
    if (u.includes('analytics/cost')) return j({ data: [{ starting_at: '${day(1).toISOString()}', group: { api_key_id: 'a1' }, cost: { amount: '41280.000000' } }], has_more: false });
    throw new Error('unexpected ' + u); };`);
  const out = spawnSync(process.execPath, ["--import", mock, "public/runner.mjs"], { env: { ...process.env, KEYSHIFT_URL: "https://keyshift.test", KEYSHIFT_TOKEN: "t", OPENAI_ADMIN_KEY: "x", ANTHROPIC_ADMIN_KEY: "y", KEYSHIFT_DAYS: "2" }, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr); assert.match(out.stdout, /openai: \$99\.00 was not tied/);
  const body = JSON.parse(/BODY(.*)/.exec(out.stdout)![1]) as { rows: { provider: string; tail: string; day: string; usd: number }[]; caps: { provider: string; tail: string; cap_usd: number }[] };
  const key = (n: string, provider: string, last4: string) => ({ provider, fingerprint: n.repeat(64), prefix: null, last4, host: "vercel", ref: "p", varName: `${provider}_${n}` });
  await inv.addKeys(ORG, [key("1", "openai", "AAAA"), key("2", "openai", "BBBB"), key("3", "anthropic", "igAA"), key("4", "openai", "CCCC")]);
  const r = await inv.addSpend(ORG, [...body.rows, { provider: "openai", tail: "ZZZZ", day: body.rows[0].day, usd: 1 }], "runner"); assert.deepEqual(r.unmatched, ["OpenAI …ZZZZ"]);
  assert.equal(await inv.setVerifiedCaps(ORG, body.caps), 1);
  const by = Object.fromEntries((await inv.listKeys(ORG)).map((k) => [k.last4, k]));
  assert.deepEqual([by.AAAA.spend30, by.BBBB.spend30, by.igAA.spend30, by.CCCC.spend30], [12.5, 3, 412.8, 0]);
  assert.equal(by.CCCC.spendAsOf, null, "no data is not $0"); assert.equal(by.AAAA.cap, "verified"); assert.equal(by.AAAA.capUsd, 50); assert.equal(by.BBBB.cap, "unknown");
});
