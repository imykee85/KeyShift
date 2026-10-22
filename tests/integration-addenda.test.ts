// Addendum A and B acceptance tests against a real Postgres (TEST_DATABASE_URL, wiped). Fake values only.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && "set TEST_DATABASE_URL to run";
if (URL_) process.env.DATABASE_URL = URL_;
process.env.KEYSHIFT_SECRET_KEY = "test-secret-key-that-is-long-enough-1234";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const RAW = ["sk-proj-" + "Qw3Er4Ty5Ui6".repeat(4), "sk-ant-api03-" + "Op7As8Df9Gh0".repeat(4), "gsk_" + "Jk1Lz2Xc3Vb4".repeat(4)];
let db: typeof import("../src/lib/db").db, inv: typeof import("../src/lib/inventory"), inc: typeof import("../src/lib/incidents"), audit: typeof import("../src/lib/audit"), leak: typeof import("../src/lib/leak"), ev: typeof import("../src/lib/evidence");
const ORG = "addenda1";
before(async () => {
  if (skip) return;
  ({ db } = await import("../src/lib/db")); inv = await import("../src/lib/inventory"); inc = await import("../src/lib/incidents"); audit = await import("../src/lib/audit"); leak = await import("../src/lib/leak"); ev = await import("../src/lib/evidence");
  await db.org.deleteMany({ where: { id: { in: [ORG, "addenda2"] } } });
  await db.leakEntry.deleteMany({});
  await db.org.create({ data: { id: ORG, plan: "growth", planUntil: new Date(Date.now() + 20 * 86400000) } });
  const add = (n: number, provider: string, runtime: string, host: string, extra = {}) => inv.parseNewKey({ provider, fingerprint: sha(RAW[n] ?? `filler-${n}-${provider}`), prefix: null, last4: (RAW[n] ?? "abcd").slice(-4), host, ref: runtime, runtimeRef: runtime, varName: `${provider.toUpperCase()}_KEY_${n}`, ...extra });
  await inv.addKeys(ORG, [add(0, "openai", "web:production", "vercel"), add(1, "anthropic", "web:production", "vercel"), add(1, "anthropic", "worker:production", "vercel"), add(3, "higgsfield", "worker:production", "vercel"), add(4, "supabase", "worker:production", "vercel"), add(2, "openai", "ci:main", "github")], "Mike", "Mike");
});
const keyBy = async (prefix: string) => (await db.key.findFirstOrThrow({ where: { orgId: ORG, label: { startsWith: prefix } } }));

test("A1/A2 via the database: host and package incidents pick the right keys; a package needs its runtimes", { skip }, async () => {
  const h = await inc.declareIncident(ORG, "Mike", { kind: "host", name: "Vercel" });
  const hi = await inc.getIncident(ORG, h.id);
  assert.equal(hi.rows.length, 4);
  assert.ok(!hi.rows.some((r) => r.label.startsWith("OPENAI_KEY_2")));
  await assert.rejects(inc.declareIncident(ORG, "Mike", { kind: "package", name: "litellm" }), (e: { code: string }) => e.code === "NEEDS_RUNTIMES");
  const p = await inc.declareIncident(ORG, "Mike", { kind: "package", name: "litellm", runtimes: ["worker:production"] });
  const pi = await inc.getIncident(ORG, p.id);
  assert.deepEqual(pi.rows.map((r) => r.label.split("_")[0]).sort(), ["ANTHROPIC", "HIGGSFIELD", "SUPABASE"]);
  const all = await inc.declareIncident(ORG, "Mike", { kind: "package", name: "other-pkg", runtimes: "all" });
  assert.equal((await inc.getIncident(ORG, all.id)).rows.length, 5);
});

test("A8 a package incident blocks rotation until the clean build is ticked or overridden", { skip }, async () => {
  const p = (await inc.listIncidents(ORG)).find((i) => i.sourceName === "litellm")!;
  const first = (await inc.getIncident(ORG, p.id)).rows[0];
  await assert.rejects(inc.updateIncident(ORG, p.id, "Mike", { keys: [{ keyId: first.keyId, action: "rotate" }] }), (e: { code: string }) => e.code === "CLEAN_BUILD_FIRST");
  await inc.updateIncident(ORG, p.id, "Mike", { cleanBuild: true });
  await inc.updateIncident(ORG, p.id, "Mike", { keys: [{ keyId: first.keyId, action: "rotate" }] });
  assert.equal((await inc.getIncident(ORG, p.id)).rows.find((r) => r.keyId === first.keyId)!.state, "rotated");
});

test("closing needs every key rotated, not affected or accepted with a reason; reasons are required", { skip }, async () => {
  const p = (await inc.listIncidents(ORG)).find((i) => i.sourceName === "litellm")!;
  await assert.rejects(inc.updateIncident(ORG, p.id, "Mike", { close: true }), /before closing/);
  const rest = (await inc.getIncident(ORG, p.id)).rows.filter((r) => r.state === "to_rotate");
  await assert.rejects(inc.updateIncident(ORG, p.id, "Mike", { keys: [{ keyId: rest[0].keyId, action: "accept" }] }), /Reason is required/);
  await inc.updateIncident(ORG, p.id, "Mike", { keys: [{ keyId: rest[0].keyId, action: "accept", reason: "Read-only key, revoked at provider" }, ...rest.slice(1).map((r) => ({ keyId: r.keyId, action: "rotate" }))] });
  await inc.updateIncident(ORG, p.id, "Mike", { close: true });
  assert.equal((await inc.getIncident(ORG, p.id)).status, "closed");
});

test("rotated-after keys wait for revocation to be confirmed", { skip }, async () => {
  const k = await keyBy("HIGGSFIELD");
  await db.key.update({ where: { id: k.id }, data: { createdAt: new Date(Date.now() - 30 * 86400000) } });
  await db.rotation.create({ data: { keyId: k.id, method: "manual", createdAt: new Date(Date.now() - 2 * 86400000) } });
  const r = await inc.declareIncident(ORG, "Mike", { kind: "host", name: "vercel", windowStart: new Date(Date.now() - 6 * 86400000).toISOString(), windowEnd: new Date(Date.now() - 4 * 86400000).toISOString() });
  const row = (await inc.getIncident(ORG, r.id)).rows.find((x) => x.keyId === k.id)!;
  assert.equal(row.evidence, "rotated_after"); assert.equal(row.state, "to_rotate");
  await inc.updateIncident(ORG, r.id, "Mike", { keys: [{ keyId: k.id, action: "confirm_revoked" }] });
  assert.equal((await inc.getIncident(ORG, r.id)).rows.find((x) => x.keyId === k.id)!.state, "rotated");
});

test("B10 known-leak list: a contributed exposed hash is found; another key is not; withdrawing removes it", { skip }, async () => {
  const open = (await inc.listIncidents(ORG)).find((i) => i.status === "open" && i.sourceName === "Vercel")!;
  const k = await keyBy("OPENAI_KEY_0");
  await inc.updateIncident(ORG, open.id, "Mike", { keys: [{ keyId: k.id, action: "contribute" }] });
  const h = sha(RAW[0]);
  assert.ok((await leak.range(h.slice(0, 5))).includes(h.slice(5)));
  assert.ok((await leak.inCorpus([h])).has(h));
  assert.equal((await leak.inCorpus([sha(RAW[2])])).size, 0);
  const r = await leak.range("00000"); assert.ok(r.length >= 20, "decoys pad every answer");
  await inc.updateIncident(ORG, open.id, "Mike", { keys: [{ keyId: k.id, action: "withdraw" }] });
  assert.equal((await leak.inCorpus([h])).size, 0);
});

test("adding a key that is in the leak list reports it (the route then opens an incident)", { skip }, async () => {
  const h = sha("sk-proj-" + "Mn5Bv6Cx7Za8".repeat(4));
  await db.leakEntry.create({ data: { hashPrefix: h.slice(0, 5), hashSuffix: h.slice(5), sourceClass: "partner" } });
  const r = await inv.addKeys(ORG, [inv.parseNewKey({ provider: "openai", fingerprint: h, last4: "Za8x", host: "local", ref: "laptop" })], "Mike", "Mike");
  assert.equal(r.leakMatches.length, 1);
  const id = await inc.openFromLeakMatch(ORG, "Mike", r.leakMatches);
  assert.equal((await inc.getIncident(ORG, id!)).rows[0].evidence, "exposed");
});

test("B15/B16 audit log: append-only, and tampering breaks the chain at that event", { skip }, async () => {
  assert.equal((await audit.verifyChain(ORG)).ok, true);
  const first = await db.auditEvent.findFirstOrThrow({ where: { orgId: ORG }, orderBy: { id: "asc" }, skip: 2 });
  await assert.rejects(db.auditEvent.update({ where: { id: first.id }, data: { kind: "rotated" } }), /append-only/);
  await assert.rejects(db.auditEvent.delete({ where: { id: first.id } }), /append-only/);
  await db.$executeRawUnsafe("ALTER TABLE audit_events DISABLE TRIGGER audit_events_no_change");
  await db.$executeRawUnsafe(`UPDATE audit_events SET subject = '{"forged":true}' WHERE id = ${first.id}`);
  await db.$executeRawUnsafe("ALTER TABLE audit_events ENABLE TRIGGER audit_events_no_change");
  const v = await audit.verifyChain(ORG);
  assert.equal(v.ok, false); assert.equal(v.brokenAt, String(first.id));
});

test("B17 evidence export: CSV and PDF carry no key value, have the footer, never claim compliance", { skip }, async () => {
  const csv = await ev.exportEvidence(ORG, "Mike", "csv", new Date(Date.now() - 86400000 * 30), new Date()) as string;
  const pdf = Buffer.from(await ev.exportEvidence(ORG, "Mike", "pdf", new Date(Date.now() - 86400000 * 30), new Date()) as Uint8Array).toString("latin1");
  for (const out of [csv, pdf]) {
    assert.ok(out.includes("Not an audit opinion"));
    assert.ok(!/SOC ?2 compliant|certified/i.test(out));
    for (const r of RAW) assert.ok(!out.includes(r) && !out.includes(r.slice(8, 20)));
  }
  assert.ok(pdf.startsWith("%PDF-1.4") && pdf.trimEnd().endsWith("%%EOF"));
  assert.ok(csv.includes(sha(RAW[0])), "fingerprints are listed");
});

test("A12 no raw value anywhere in the database", { skip }, async () => {
  const dump = JSON.stringify(await Promise.all([db.key.findMany(), db.keyLocation.findMany(), db.incident.findMany(), db.incidentKey.findMany(), db.auditEvent.findMany(), db.leakEntry.findMany(), db.rotation.findMany(), db.alert.findMany()]), (_k, v) => (typeof v === "bigint" ? String(v) : v));
  for (const r of RAW) assert.ok(!dump.includes(r) && !dump.includes(r.slice(8, 20)), "raw value found");
});
