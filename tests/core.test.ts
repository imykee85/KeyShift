import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { scanText, overallScore, levelOf, containsSecret } from "../src/lib/core/detect";
import { riskOf, isSpike, flaggedDays } from "../src/lib/core/risk";
import { stepsFor } from "../src/lib/core/playbook";
import { incidentStatus, digestText } from "../src/lib/core/messages";
import { logic } from "./load-logic.mjs";

const h = async (v: string) => createHash("sha256").update(v).digest("hex");
const r = (c: string, n: number) => c.repeat(Math.ceil(n / c.length)).slice(0, n);
const FIXTURES = [
  `OPENAI_API_KEY=sk-proj-${r("Ab3", 40)}\nANTHROPIC_API_KEY=sk-ant-api03-${r("Cd4", 40)}\nGROQ_API_KEY=gsk_${r("Ef5", 44)}`,
  `NEXT_PUBLIC_GEMINI_API_KEY=AIza${r("Gh6", 35)}`,
  `export VITE_OPENAI_KEY=sk-proj-${r("Ij7", 30)}`,
  `const client = new OpenAI({ apiKey: "sk-proj-${r("Kl8", 30)}" })`,
  `{"anthropicKey": "sk-ant-api03-${r("Mn9", 30)}"}`,
  `OPENAI_API_KEY=sk-${"x".repeat(40)}\nOPENAI_API_KEY=your_api_key_here`,
  `FAL_KEY=${r("3f9a1c7e", 36)}:${r("b5d20e4f", 32)}\nHIGGSFIELD_API_KEY=${r("Qr2St", 40)}`,
  `STRIPE_SECRET_KEY=sk_live_${r("Uv3", 30)}\nDATABASE_URL=postgresql://user:Hq7vRz2@db.acme.net/db`,
];

test("the app's detector gives the same answers as the public scanner on every fixture", async () => {
  for (const f of FIXTURES) for (const src of ["pasted", "app.ts"]) {
    const a = await scanText(f, src, h), b = await logic.scanText(f, src, h);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), f.slice(0, 30));
    assert.equal(overallScore(a), logic.overallScore(b));
  }
});
test("a clean env is Healthy; a public key is at least 40", async () => {
  assert.equal(levelOf(overallScore(await scanText(FIXTURES[0], "pasted", h))), "Healthy");
  assert.ok(overallScore(await scanText(FIXTURES[1], "pasted", h)) >= 40);
});
test("containsSecret catches real-looking values and ignores placeholders", () => {
  assert.ok(containsSecret(`note sk-proj-${r("Zz9", 30)}`));
  assert.ok(!containsSecret("OPENAI_API_KEY"));
  assert.ok(!containsSecret(`sk-${"x".repeat(40)}`));
});

const day = (s: string) => new Date(s + "T00:00:00Z");
const base = { rotationDays: 7, isAI: true, cap: "verified" as const, public: false, hardcoded: false, hostCount: 1, activeSpike: false };
test("risk: no rotation date is +25, AI with no known cap +15", () => {
  assert.equal(riskOf({ ...base, lastRotatedAt: null }).score, 25);
  assert.equal(riskOf({ ...base, lastRotatedAt: null, cap: "unknown" as const }).score, 40);
});
test("risk: overdue is 20 + 1.5/day, capped at 40", () => {
  const today = day("2026-10-22");
  assert.equal(riskOf({ ...base, lastRotatedAt: day("2026-10-11") }, today).score, 26); // 4 days overdue -> 20 + 6
  assert.equal(riskOf({ ...base, lastRotatedAt: day("2026-01-01") }, today).score, 40);
});
test("risk: due today or tomorrow +8; fresh key 0", () => {
  const today = day("2026-10-22");
  assert.equal(riskOf({ ...base, lastRotatedAt: day("2026-10-15") }, today).score, 8);
  assert.equal(riskOf({ ...base, lastRotatedAt: day("2026-10-16") }, today).score, 8);
  assert.equal(riskOf({ ...base, lastRotatedAt: day("2026-10-20") }, today).score, 0);
});
test("risk: public 40, hardcoded 30, extra hosts 8 each, spike 25, capped at 100", () => {
  const today = day("2026-10-22"), fresh = day("2026-10-21");
  assert.equal(riskOf({ ...base, lastRotatedAt: fresh, public: true }, today).score, 40);
  assert.equal(riskOf({ ...base, lastRotatedAt: fresh, hostCount: 3 }, today).score, 16);
  assert.equal(riskOf({ ...base, lastRotatedAt: null, public: true, hardcoded: true, activeSpike: true, cap: "unknown" as const }, today).score, 100);
  assert.equal(riskOf({ ...base, lastRotatedAt: fresh, public: true }, today).level, "Elevated");
});
test("spike rule (fixture 11)", () => {
  const hist = [38, 40, 35, 42, 37, 39, 36, 41, 38, 34, 43, 37, 40, 38];
  assert.ok(isSpike(hist, 287)); assert.ok(!isSpike(hist, 44)); assert.ok(!isSpike(hist.slice(0, 5), 287));
  const series = [...hist, 287].map((usd, i) => ({ day: `2026-10-${String(i + 1).padStart(2, "0")}`, usd }));
  assert.deepEqual([...flaggedDays(series)], ["2026-10-15"]);
});
test("playbook adds the move-server-side step only for public keys and the cap step only without a cap", () => {
  assert.ok(stepsFor({ public: true, cap: "verified" as const, isAI: true }).some((s) => s.id === "unprefix"));
  assert.ok(!stepsFor({ public: false, cap: "verified" as const, isAI: true }).some((s) => s.id === "unprefix" || s.id === "cap"));
  assert.ok(stepsFor({ public: false, cap: "unknown" as const, isAI: true }).some((s) => s.id === "cap"));
});
test("incident status and digest text", () => {
  const t = incidentStatus({ host: "Vercel", done: 3, total: 5, remaining: ["OPENAI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY"], date: day("2026-10-22") });
  assert.equal(t, "Incident update (Oct 22): Vercel reported unauthorised access to stored environment variables. We're rotating every secret held there. Progress: 3/5 rotated. Remaining: OPENAI_API_KEY, SUPABASE_SERVICE_ROLE_KEY.");
  const d = digestText({ date: day("2026-10-26"), toRotate: 3, spikes: 1, exposed: 2, items: [{ severity: "critical", label: "OPENAI_API_KEY", last4: "f3Qa", text: "$287 in one day vs $38 normal. Check usage, then rotate." }], appUrl: "https://x" });
  assert.match(d, /KeyShift weekly · Oct 26\*\n3 to rotate · 1 spend spike · 2 exposed/);
  assert.match(d, /🔴 OPENAI_API_KEY \(…f3Qa\): \$287 in one day/);
});
