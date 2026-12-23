import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { fakeKey } from "./fake-github";

const URL_ = process.env.TEST_DATABASE_URL, skip = !URL_ && "set TEST_DATABASE_URL to run";
if (URL_) process.env.DATABASE_URL = URL_;
Object.assign(process.env, { KS_VERCEL_SLUG: "ks", KS_VERCEL_CLIENT_ID: "oac_x", KS_VERCEL_CLIENT_SECRET: "s" });
const ORG = "vc1", real = globalThis.fetch;
let db: typeof import("../src/lib/db").db, vc: typeof import("../src/lib/vercel"), inv: typeof import("../src/lib/inventory");
before(async () => { if (skip) return; ({ db } = await import("../src/lib/db")); vc = await import("../src/lib/vercel"); inv = await import("../src/lib/inventory"); await db.org.deleteMany({ where: { id: ORG } }); await db.org.create({ data: { id: ORG, plan: "startup" } }); await db.vercelInstall.create({ data: { orgId: ORG, installationId: "icfg_1", teamId: "team_1" } }); });
after(async () => { globalThis.fetch = real; if (!skip) await db.org.deleteMany({ where: { id: ORG } }); });

test("readable values are scanned, Secrets are tracked by name, nothing raw is stored, and a second check adds nothing", { skip }, async () => {
  const pub = fakeKey("gsk_", 52), srv = fakeKey("sk-ant-api03-", 95);
  globalThis.fetch = (async (u: string | URL) => {
    const p = new URL(String(u)).pathname, j = (b: unknown) => new Response(JSON.stringify(b));
    if (p === "/v2/oauth/access_token") return j({ access_token: "t" });
    if (p === "/v10/projects") return j({ projects: [{ id: "prj_1", name: "shop" }], pagination: {} });
    if (p === "/v10/projects/prj_1/env") return j({ envs: [
      { id: "1", key: "NEXT_PUBLIC_GROQ_API_KEY", type: "encrypted", visibility: "config", target: ["production"] },
      { id: "2", key: "ANTHROPIC_API_KEY", type: "plain", value: srv, target: ["production"] },
      { id: "3", key: "OPENAI_API_KEY", type: "sensitive", visibility: "secret", target: ["production"] },
      { id: "4", key: "SITE_NAME", type: "plain", value: "shop", target: ["production"] },
      { id: "5", key: "VERCEL_URL", type: "system", value: "x" }] });
    if (p === "/v1/projects/prj_1/env/1") return j({ value: pub });
    return new Response("no", { status: 404 });
  }) as typeof fetch;
  const r = await vc.syncVercel(ORG, "icfg_1", "M");
  assert.deepEqual([r.projects, r.variables, r.secrets, r.tracked, r.added], [1, 4, 1, 3, 3]);
  const by = Object.fromEntries((await inv.listKeys(ORG)).map((k) => [k.provider, k]));
  assert.ok(by.groq.public && by.groq.risk.score > by.anthropic.risk.score, "a readable NEXT_PUBLIC_ value reaches the browser");
  assert.equal(by.openai.last4, ""); assert.equal(by.openai.label, "OPENAI_API_KEY"); assert.equal(by.openai.locations[0].host, "vercel");
  const stored = JSON.stringify([r, await db.key.findMany({ where: { orgId: ORG }, include: { locations: true } }), await db.auditEvent.findMany({ where: { orgId: ORG } })], (_, v) => (typeof v === "bigint" ? String(v) : v));
  assert.ok(!stored.includes(pub) && !stored.includes(srv));
  assert.equal((await vc.syncVercel(ORG, "icfg_1", "M")).added, 0);
  await assert.rejects(vc.syncVercel("someone-else", "icfg_1", "M"));
});
