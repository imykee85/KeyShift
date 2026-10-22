// Addendum A and B acceptance tests that need no database.
import test from "node:test";
import assert from "node:assert/strict";
import { blastRadius, evidenceFor, prioritise, rankOf, statusUpdate } from "../src/lib/core/incident";
import { effectiveCap, suggestedCap, worstCase, worstCaseText } from "../src/lib/core/caps";
import { spikeText } from "../src/lib/core/items";
import { riskOf } from "../src/lib/core/risk";

const d = (s: string) => new Date(s + "T00:00:00Z");
const keys = [
  { id: "openai", provider: "openai", providerName: "OpenAI", isAI: true, createdAt: d("2026-01-01"), spend30: 300, hostCount: 2, publicOrHard: false },
  { id: "anthropic", provider: "anthropic", providerName: "Anthropic", isAI: true, createdAt: d("2026-01-01"), spend30: 100, hostCount: 1, publicOrHard: false },
  { id: "higgs", provider: "higgsfield", providerName: "Higgsfield", isAI: true, createdAt: d("2026-01-01"), spend30: 10, hostCount: 1, publicOrHard: false },
  { id: "supa", provider: "supabase", providerName: "Supabase service role", isAI: false, createdAt: d("2026-01-01"), spend30: 0, hostCount: 1, publicOrHard: false },
  { id: "ci-openai", provider: "openai", providerName: "OpenAI", isAI: true, createdAt: d("2026-01-01"), spend30: 50, hostCount: 1, publicOrHard: false },
];
const locs = [
  { keyId: "openai", host: "vercel", runtimeRef: "web:production", exposure: null }, { keyId: "openai", host: "railway", runtimeRef: "web:production", exposure: null },
  { keyId: "anthropic", host: "vercel", runtimeRef: "web:production", exposure: null },
  { keyId: "anthropic", host: "vercel", runtimeRef: "worker:production", exposure: null }, { keyId: "higgs", host: "vercel", runtimeRef: "worker:production", exposure: null }, { keyId: "supa", host: "vercel", runtimeRef: "worker:production", exposure: null },
  { keyId: "ci-openai", host: "github", runtimeRef: "ci:main", exposure: null },
];
const labels = { vercel: "Vercel", railway: "Railway", github: "GitHub" };

test("A1 host radius: every key on the host, nothing only on ci:main", () => {
  const r = blastRadius({ kind: "host", name: "Vercel", hostLabels: labels, locations: locs, keys });
  assert.deepEqual([...r].sort(), ["anthropic", "higgs", "openai", "supa"]);
});
test("A2 package radius is exactly the worker; 'not sure' is every runtime", () => {
  assert.deepEqual([...blastRadius({ kind: "package", name: "litellm", runtimes: ["worker:production"], locations: locs, keys })].sort(), ["anthropic", "higgs", "supa"]);
  assert.equal(blastRadius({ kind: "package", name: "litellm", runtimes: ["web:production", "worker:production", "ci:main"], locations: locs, keys }).size, 5);
});
test("A3 a key on two hosts is in the radius if either matches", () => {
  assert.ok(blastRadius({ kind: "host", name: "railway", hostLabels: labels, locations: locs, keys }).has("openai"));
});
test("vendor radius: chosen keys, else keys of a matching provider", () => {
  assert.deepEqual([...blastRadius({ kind: "vendor", name: "OpenAI", locations: locs, keys })].sort(), ["ci-openai", "openai"]);
  assert.deepEqual([...blastRadius({ kind: "vendor", name: "Some AI tool", vendorKeyIds: ["higgs"], locations: locs, keys })], ["higgs"]);
});

const win = { windowStart: d("2026-10-10"), windowEnd: d("2026-10-12"), spikeDays: [] as string[], now: d("2026-10-22") };
test("A4 note: rotated 10 days before the window -> the current value was live in the window, so exposed (owner asked)", () => {
  assert.equal(evidenceFor({ ...win, createdAt: d("2026-01-01"), rotations: [d("2026-09-30")] }), "exposed");
});
test("A5 replaced after the window -> rotated_after, low priority until revocation is confirmed", () => {
  const ev = evidenceFor({ ...win, createdAt: d("2026-01-01"), rotations: [d("2026-10-15")] });
  assert.equal(ev, "rotated_after");
  assert.equal(rankOf(ev, { publicOrHard: false, isAI: true }), 4);
  assert.equal(rankOf(ev, { publicOrHard: false, isAI: true }, true), 9);
});
test("A6 a flagged spike inside the window (+2 days) -> abuse_signal, ranked first", () => {
  assert.equal(evidenceFor({ ...win, createdAt: d("2026-01-01"), rotations: [], spikeDays: ["2026-10-13"] }), "abuse_signal");
  assert.equal(rankOf("abuse_signal", { publicOrHard: false, isAI: false }), 0);
  assert.equal(evidenceFor({ ...win, createdAt: d("2026-01-01"), rotations: [], spikeDays: ["2026-10-20"] }), "exposed");
});
test("A7 unknown window -> exposed", () => {
  assert.equal(evidenceFor({ createdAt: d("2026-01-01"), rotations: [d("2026-10-01")], windowStart: null, windowEnd: null, spikeDays: [] }), "exposed");
});
test("not affected: created after the window; changed mid-window -> exposed", () => {
  assert.equal(evidenceFor({ ...win, createdAt: d("2026-10-15"), rotations: [] }), "not_affected");
  assert.equal(evidenceFor({ ...win, createdAt: d("2026-01-01"), rotations: [d("2026-10-11")] }), "exposed");
});
test("priority: rank, then spend, then hosts", () => {
  const o = prioritise([{ id: "a", rank: 2, spend30: 10, hostCount: 1 }, { id: "b", rank: 2, spend30: 90, hostCount: 1 }, { id: "c", rank: 0, spend30: 0, hostCount: 1 }, { id: "d", rank: 2, spend30: 10, hostCount: 3 }]);
  assert.deepEqual(o.map((x) => x.id), ["c", "b", "d", "a"]);
  assert.equal(rankOf("exposed", { publicOrHard: true, isAI: true }), 1);
  assert.equal(rankOf("exposed", { publicOrHard: false, isAI: false }), 3);
});
test("A9 status text holds only supplied facts; no statement -> unverified report", () => {
  const t = statusUpdate({ date: d("2026-10-22"), sourceName: "litellm", sourceKind: "package", verification: "unverified", rotated: 1, total: 3, abuse: 0, remaining: ["A", "B"] });
  assert.equal(t, "Incident update (2026-10-22): litellm (package) — unverified report.\nWindow: unknown to unknown.\nProgress: 1/3 keys rotated. 0 showed unusual spend.\nRemaining: A, B.\nNext update: to be set");
  assert.ok(!/stolen|hacked|breach/i.test(t));
});

const now = d("2026-10-22");
test("B1 worst case: $200 monthly + $50 daily (= $1,500) + 1 unknown", () => {
  const w = worstCase([{ isAI: true, cap: "verified", capUsd: 200, capPeriod: "monthly" }, { isAI: true, cap: "declared", capUsd: 50, capPeriod: "daily" }, { isAI: true, cap: "unknown", capUsd: null, capPeriod: null }, { isAI: false, cap: "unknown", capUsd: null, capPeriod: null }]);
  assert.deepEqual(w, { bounded: 1700, unbounded: 1 });
  assert.equal(worstCaseText(w), "$1,700 a month + 1 key with no known cap");
  assert.equal(worstCaseText({ bounded: 1700, unbounded: 0 }), "$1,700 a month");
});
test("B2 a declared cap not re-confirmed for 31 days decays to unknown", () => {
  assert.equal(effectiveCap({ capStatus: "declared", capVerifiedAt: d("2026-09-21") }, now), "unknown");
  assert.equal(effectiveCap({ capStatus: "declared", capVerifiedAt: d("2026-10-01") }, now), "declared");
  assert.equal(effectiveCap({ capStatus: "verified", capVerifiedAt: d("2026-10-01") }, now), "declared");
  assert.equal(effectiveCap({ capStatus: "verified", capVerifiedAt: d("2026-10-20") }, now), "verified");
});
test("B3 suggested cap needs 14 days and follows ceil(1.5 × p95 × 30)", () => {
  assert.equal(suggestedCap(Array(13).fill(10)), null);
  const days = [...Array(19).fill(10), 40]; // p95 of 20 values = the 19th smallest = 10
  assert.equal(suggestedCap(days), 450); // 1.5 × 10 × 30 = 450
  assert.equal(suggestedCap([...Array(10).fill(10), ...Array(10).fill(40)]), 1800); // p95 = 40 -> 1800
});
test("B4 spike text carries the data-age caveat and never says real-time", () => {
  const t = spikeText({ label: "K", last4: "abcd", activeSpike: true, public: false, hardcoded: false, rotationDays: 7, series: [...Array(14).fill({ usd: 38 }), { usd: 287, day: "2026-10-21" }], risk: { dueInDays: 3 } });
  assert.match(t, /Usage data can be up to a day old/); assert.ok(!/real-time/i.test(t));
});
test("score: cap states and machine flags", () => {
  const b = { lastRotatedAt: d("2026-10-21"), rotationDays: 7, isAI: true, public: false, hardcoded: false, hostCount: 1, activeSpike: false };
  assert.equal(riskOf({ ...b, cap: "unknown" }, now).score, 15);
  assert.equal(riskOf({ ...b, cap: "declared" }, now).score, 5);
  assert.equal(riskOf({ ...b, cap: "verified" }, now).score, 0);
  assert.equal(riskOf({ ...b, cap: "verified", agentReadable: true, worldReadable: true, gitTracked: true }, now).score, 60);
});
