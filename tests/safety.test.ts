import test, { before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
const URL_ = process.env.TEST_DATABASE_URL, skip = !URL_ && "set TEST_DATABASE_URL to run";
if (URL_) process.env.DATABASE_URL = URL_;
let db: typeof import("../src/lib/db").db;
before(async () => { if (!skip) { ({ db } = await import("../src/lib/db")); await db.org.deleteMany({ where: { id: { in: ["sf1", "sf2"] } } }); await db.rateLimit.deleteMany({ where: { key: { startsWith: "t:" } } }); await db.paymentEvent.deleteMany({ where: { id: { startsWith: "sf_" } } }); } });

test("limits hold under simultaneous calls and reopen after the window", { skip }, async () => {
  const { limit } = await import("../src/lib/limit");
  const r = await Promise.allSettled(Array.from({ length: 12 }, () => limit("t:a", 5, 600))); assert.equal(r.filter((x) => x.status === "fulfilled").length, 5);
  await limit("t:b", 5, 600); await db.rateLimit.update({ where: { key: "t:a" }, data: { startAt: new Date(Date.now() - 601_000) } }); await limit("t:a", 5, 600);
  await assert.rejects(Promise.all(Array.from({ length: 6 }, () => limit("t:a", 5, 600))));
});
test("a full refund ends the plan, a part refund and a pending one do not, and no secret means no webhook", { skip }, async () => {
  const { handleWebhook } = await import("../src/lib/whop"), key = "ws_" + "d".repeat(40); process.env.WHOP_WEBHOOK_SECRET = key; process.env.WHOP_COMPANY_ID = "";
  await db.org.create({ data: { id: "sf1", plan: "growth", planUntil: new Date(Date.now() + 1e9), whopMembershipId: "mem_sf" } });
  let n = 0; const send = (data: object, k = key) => { const raw = JSON.stringify({ type: "refund.updated", data }), id = "sf_" + n++, ts = String(Math.floor(Date.now() / 1000)); return handleWebhook(raw, new Headers({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": "v1," + createHmac("sha256", k).update(`${id}.${ts}.${raw}`).digest("base64") })); };
  const plan = async () => (await db.org.findUniqueOrThrow({ where: { id: "sf1" } })).plan, payment = { total: 49, membership: { id: "mem_sf" } };
  assert.equal((await send({ status: "pending", amount: 49, payment })).outcome, "refund pending"); assert.equal((await send({ status: "succeeded", amount: 10, payment })).outcome, "part refund"); assert.equal(await plan(), "growth");
  assert.equal((await send({ status: "succeeded", amount: 49, payment })).outcome, "refunded, plan ended"); assert.equal(await plan(), "free");
  process.env.WHOP_WEBHOOK_SECRET = ""; assert.equal((await send({}, "")).status, 401);
});
test("deleting a workspace needs an admin and the typed word, and leaves nothing behind", { skip }, async () => {
  const { deleteWorkspace } = await import("../src/lib/delete-workspace"), { audit } = await import("../src/lib/audit");
  await db.org.create({ data: { id: "sf2" } });
  const k = await db.key.create({ data: { orgId: "sf2", provider: "openai", isAI: true, fingerprint: "a".repeat(64), last4: "abcd", label: "K", rotationDays: 30, locations: { create: { host: "vercel", ref: "x" } } } });
  await db.agentToken.create({ data: { orgId: "sf2", userId: "sf2", name: "x", tokenHash: "h-sf2" } }); await audit("sf2", "M", "key_added", { key: k.id });
  const s = { userId: "sf2", orgId: "sf2", isAdmin: true, name: "M" };
  await assert.rejects(deleteWorkspace({ ...s, isAdmin: false }, "DELETE")); await assert.rejects(deleteWorkspace(s, "delete")); assert.ok(await db.org.findUnique({ where: { id: "sf2" } }));
  await deleteWorkspace(s, "DELETE");
  assert.deepEqual([await db.org.count({ where: { id: "sf2" } }), await db.key.count({ where: { orgId: "sf2" } }), await db.keyLocation.count({ where: { keyId: k.id } }), await db.agentToken.count({ where: { orgId: "sf2" } }), await db.auditEvent.count({ where: { orgId: "sf2" } })], [0, 0, 0, 0, 0]);
});
test("every table with a workspace id is removed with the workspace", () => {
  for (const m of readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8").matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) if (/@map\("org_id"\)/.test(m[2]) && m[1] !== "PaymentEvent") assert.match(m[2], /org\s+Org\s+@relation\(.*onDelete: Cascade/, m[1]);
});
