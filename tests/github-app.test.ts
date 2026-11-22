import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
process.env.GITHUB_APP_ID = "123";
process.env.GITHUB_APP_SLUG = "keyshift-repo-scan";
process.env.GITHUB_APP_PRIVATE_KEY = privateKey;

const SECRET = "sk-proj-" + "Zq8wRt2Lm4Np".repeat(3) + "E2E9";
const files: Record<string, string> = {
  "src/a.ts": `const k = "${SECRET}";`,
  "README.md": "nothing here",
  "node_modules/x/index.js": `const k = "${SECRET}";`,
  "logo.png": "binary",
};

test("scanRepo finds keys, keeps fingerprints only, and skips dependencies and binaries", async () => {
  const seen: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    seen.push(u);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.endsWith("/access_tokens")) return json({ token: "ghs_test" });
    if (u.includes("/git/trees/")) return json({ truncated: false, tree: Object.keys(files).map((p) => ({ path: p, type: "blob", sha: p, size: 100 })) });
    if (/\/repos\/[^/]+\/[^/]+$/.test(u)) return json({ default_branch: "main" });
    if (u.includes("/git/blobs/")) {
      const path = decodeURIComponent(u.split("/git/blobs/")[1]);
      return json({ encoding: "base64", content: Buffer.from(files[path] ?? "").toString("base64") });
    }
    return json({ message: "unexpected " + u }, 500);
  }) as typeof fetch;
  try {
    const { scanRepo } = await import("../src/lib/github-app");
    const r = await scanRepo("42", "owner/repo");
    assert.equal(r.findings.length, 1);
    const f = r.findings[0];
    assert.equal(f.provider, "openai");
    assert.equal(f.locations.length, 1, "node_modules copy is skipped");
    assert.equal(f.locations[0].source, "owner/repo:src/a.ts");
    assert.equal(f.last4, SECRET.slice(-4));
    assert.ok(!JSON.stringify(r).includes(SECRET), "raw key never in the result");
    assert.ok(!seen.some((u) => u.includes("node_modules")), "dependency files are not fetched");
  } finally {
    globalThis.fetch = realFetch;
  }
});
