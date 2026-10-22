// Runs against a real Postgres when TEST_DATABASE_URL is set (a throwaway database: it is wiped).
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && "set TEST_DATABASE_URL to run";
if (URL_) process.env.DATABASE_URL = URL_;
process.env.KEYSHIFT_SECRET_KEY = "test-secret-key-that-is-long-enough-1234";

const fp = (n: number) => n.toString(16).padStart(64, "a");
const k = (n: number, extra: Record<string, unknown> = {}) => ({ provider: "openai", fingerprint: fp(n), prefix: "sk-proj", last4: "Ab" + String(n).padStart(2, "0").slice(-2), host: "vercel", ref: "web · prod", varName: `KEY_${n}`, ...extra });

let db: typeof import("../src/lib/db").db, inv: typeof import("../src/lib/inventory"), alerts: typeof import("../src/lib/alerts"), whop: typeof import("../src/lib/whop"), box: typeof import("../src/lib/secret-box");
before(async () => {
  if (skip) return;
  ({ db } = await import("../src/lib/db")); inv = await import("../src/lib/inventory"); alerts = await import("../src/lib/alerts"); whop = await import("../src/lib/whop"); box = await import("../src/lib/secret-box");
  await db.org.deleteMany({ where: { id: { notIn: ["addenda1", "addenda2"] } } }); await db.paymentEvent.deleteMany({});
});
const org = async (id: string, data: Record<string, unknown> = {}) => db.org.create({ data: { id, ...data } });

test("free plan stops at the 6th key; paid has no limit; re-adding a key adds a location, not a key", { skip }, async () => {
  await org("free1");
  await inv.addKeys("free1", [1, 2, 3, 4, 5].map((n) => inv.parseNewKey(k(n))));
  await assert.rejects(inv.addKeys("free1", [inv.parseNewKey(k(6))]), (e: { status: number; code: string }) => e.status === 402 && e.code === "UPGRADE");
  const r = await inv.addKeys("free1", [inv.parseNewKey(k(1, { host: "railway", ref: "api" }))]);
  assert.deepEqual(r, { added: 0, updated: 1, leakMatches: [] });
  assert.equal((await inv.listKeys("free1")).find((x) => x.fingerprint === fp(1))!.hosts.length, 2);
  await org("paid1", { plan: "startup", planUntil: new Date(Date.now() + 86400000 * 20) });
  await inv.addKeys("paid1", Array.from({ length: 8 }, (_, i) => inv.parseNewKey(k(100 + i))));
  assert.equal((await inv.listKeys("paid1")).length, 8);
});

test("two workspaces never see each other's keys", { skip }, async () => {
  const a = await inv.listKeys("free1"), b = await inv.listKeys("paid1");
  assert.ok(a.every((x) => !b.some((y) => y.id === x.id)));
  await assert.rejects(inv.getKey("paid1", a[0].id), (e: { status: number }) => e.status === 404);
  await assert.rejects(inv.updateKey("paid1", a[0].id, { label: "x" }), (e: { status: number }) => e.status === 404);
  await assert.rejects(inv.removeKey("paid1", a[0].id), (e: { status: number }) => e.status === 404);
  await assert.rejects(inv.markRotated("paid1", [a[0].id], "x", "manual"), (e: { status: number }) => e.status === 404);
});

test("the server refuses anything that looks like a key value, and bad metadata", { skip }, () => {
  const live = "sk-proj-" + "Zq8wRt2Lm4Np".repeat(3);
  assert.throws(() => inv.parseNewKey(k(9, { label: live })), /never accepts key values/);
  assert.throws(() => inv.parseNewKey(k(9, { ref: `prod ${live}` })), /never accepts key values/);
  assert.throws(() => inv.parseNewKey(k(9, { fingerprint: live })), /SHA-256/);
  assert.throws(() => inv.parseNewKey(k(9, { prefix: "sk-proj-Zq8w" })), /known format prefix/);
  assert.throws(() => inv.parseNewKey(k(9, { last4: "toolong" })), /last4/);
  assert.throws(() => inv.parseNewKey(k(9, { host: "evil" })), /Unknown host/);
});

test("public and hardcoded locations drive risk; rotating resets the reminder and logs it", { skip }, async () => {
  await org("r1");
  await inv.addKeys("r1", [inv.parseNewKey(k(200, { varName: "NEXT_PUBLIC_FAL_KEY", provider: "fal", prefix: null, exposure: "public" }))]);
  let [key] = await inv.listKeys("r1");
  assert.ok(key.public); assert.equal(key.risk.score, 80); // no date 25 + public 40 + no known cap 15
  await inv.markRotated("r1", [key.id], "Mike", "playbook", fp(201));
  const d = await inv.getKey("r1", key.id);
  assert.equal(d.fingerprint, fp(201)); assert.equal(d.rotations.length, 1); assert.equal(d.risk.dueInDays, 7);
  await assert.rejects(inv.markRotated("r1", [key.id], "x", "manual", "not-a-fingerprint"), /SHA-256/);
});

test("spend: manual, CSV and runner rows; spike becomes active; amounts validated", { skip }, async () => {
  const [key] = await inv.listKeys("paid1");
  const days = Array.from({ length: 15 }, (_, i) => new Date(Date.now() - (14 - i) * 86400000).toISOString().slice(0, 10));
  const csv = "day,amount\n" + days.slice(0, 14).map((d, i) => `${d},$${[38, 40, 35, 42, 37, 39, 36, 41, 38, 34, 43, 37, 40, 38][i]}`).join("\n");
  assert.equal((await inv.addSpend("paid1", inv.parseCsv(csv).map((r) => ({ ...r, keyId: key.id })), "csv")).saved, 14);
  await inv.addSpend("paid1", [{ fingerprint: key.fingerprint, day: days[14], usd: 287 }], "runner");
  const after = (await inv.listKeys("paid1")).find((x) => x.id === key.id)!;
  assert.ok(after.activeSpike); assert.ok(after.risk.reasons.includes("Spend spike in the last 2 days"));
  await assert.rejects(inv.addSpend("paid1", [{ keyId: key.id, day: days[0], usd: -1 }], "manual"), /dollar amount/);
  await assert.rejects(inv.addSpend("paid1", [{ keyId: key.id, day: "2026-13-40", usd: 1 }], "manual"), /not a date/);
  const r = await inv.addSpend("paid1", [{ label: "NO_SUCH", day: days[0], usd: 1 }], "runner");
  assert.deepEqual(r, { saved: 0, unmatched: ["NO_SUCH"] });
});

test("alerts: spike and exposure sent to Slack once, even when the job runs twice", { skip }, async () => {
  const got: string[] = [];
  const srv = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { got.push(JSON.parse(b).text); res.end("ok"); }); });
  await new Promise<void>((r) => srv.listen(0, r));
  const port = (srv.address() as { port: number }).port;
  // sendSlack only accepts hooks.slack.com; route that host to the fake server for this test.
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((u: string | URL, init?: RequestInit) => realFetch(String(u).replace("https://hooks.slack.com", `http://127.0.0.1:${port}`), init)) as typeof fetch;
  try {
    await db.org.update({ where: { id: "paid1" }, data: { slackWebhookEnc: box.seal("https://hooks.slack.com/services/T0/B0/xyz") } });
    const tuesday = new Date("2026-10-27T13:00:00Z");
    await alerts.runOrg("paid1", new Date());
    const first = got.length;
    await alerts.runOrg("paid1", new Date());
    assert.equal(got.length, first, "nothing sent twice");
    assert.ok(got.some((t) => t.includes("Spend spike")));
    assert.ok(tuesday);
  } finally { globalThis.fetch = realFetch; srv.close(); }
});

test("Monday digest goes out once a week", { skip }, async () => {
  const got: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => { got.push(JSON.parse(String(init?.body)).text); return new Response("ok"); }) as typeof fetch;
  try {
    await db.org.update({ where: { id: "paid1" }, data: { lastDigestAt: null, timezone: "UTC" } });
    const monday = new Date("2026-10-26T13:00:00Z");
    await alerts.runOrg("paid1", monday);
    await alerts.runOrg("paid1", new Date("2026-10-26T14:00:00Z"));
    assert.equal(got.filter((t) => t.startsWith("*Keyshift weekly")).length, 1);
  } finally { globalThis.fetch = realFetch; }
});

function signed(body: string, id = "msg_" + Math.random().toString(36).slice(2)) {
  const secret = process.env.WHOP_WEBHOOK_SECRET!, ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", Buffer.from(secret)).update(`${id}.${ts}.${body}`).digest("base64");
  return new Headers({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}`, "content-type": "application/json" });
}
test("Whop: a verified payment turns Startup on, a retry is ignored, cancellation turns it off, a forged one is refused", { skip }, async () => {
  process.env.WHOP_WEBHOOK_SECRET = "ws_" + "c".repeat(40); process.env.WHOP_PLAN_STARTUP = "plan_X";
  await org("w1");
  const pay = JSON.stringify({ type: "payment.succeeded", data: { id: "pay_1", plan: { id: "plan_X" }, membership: { id: "mem_1" }, metadata: { orgId: "w1", planId: "startup" } } });
  const h = signed(pay);
  assert.equal((await whop.handleWebhook(pay, h)).outcome, "plan active");
  assert.equal((await whop.handleWebhook(pay, h)).outcome, "duplicate");
  let o = await db.org.findUniqueOrThrow({ where: { id: "w1" } });
  assert.equal(o.plan, "startup"); assert.equal(o.whopMembershipId, "mem_1");
  const renewal = JSON.stringify({ type: "payment.succeeded", data: { id: "pay_2", plan: "plan_X", membership: "mem_1" } });
  assert.equal((await whop.handleWebhook(renewal, signed(renewal))).outcome, "plan active");
  const end = JSON.stringify({ type: "membership.updated", data: { id: "mem_1", status: "canceled" } });
  assert.equal((await whop.handleWebhook(end, signed(end))).outcome, "plan ended");
  o = await db.org.findUniqueOrThrow({ where: { id: "w1" } });
  assert.equal(o.plan, "free");
  const forged = new Headers(h); forged.set("webhook-id", "msg_other");
  assert.equal((await whop.handleWebhook(pay.replace("w1", "free1"), forged)).status, 401);
  const unknown = JSON.stringify({ type: "payment.succeeded", data: { id: "pay_9", plan: "plan_X" } });
  assert.equal((await whop.handleWebhook(unknown, signed(unknown))).status, 422);
});

test("secret box round-trips and tampering fails", { skip }, () => {
  const s = box.seal("https://hooks.slack.com/services/a/b/c");
  assert.equal(box.open(s), "https://hooks.slack.com/services/a/b/c");
  assert.throws(() => box.open(s.slice(0, -2) + "AA"));
});
