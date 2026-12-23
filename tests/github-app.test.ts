import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeGithub, fakeKey } from "./fake-github";

test("scanRepo reads every file and the history, keeps fingerprints only, and skips dependencies and binaries", async () => {
  const gh = new FakeGithub();
  try {
    const inCode = fakeKey("sk-proj-"), inEnv = fakeKey("sk-ant-api03-", 90), old = fakeKey("gsk_", 52), deep = `${"nested-folder-name/".repeat(9)}config.py`;
    gh.commit({ "src/a.ts": `const k = "${inCode}";\n`, ".env": `ANTHROPIC_API_KEY=${inEnv}\n`, "old.env": `GROQ_API_KEY=${old}\n`, "node_modules/x/index.js": `const k = "${fakeKey("sk-proj-")}";`, "logo.dat": "\0\0" + fakeKey("sk-proj-") });
    gh.commit({ "old.env": null });
    const many = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`lib/f${i}.ts`, `export const n = ${i};\n`]));
    gh.commit({ ...many, [deep]: `OPENAI = "${inCode}"\n` });
    const { scanRepo } = await import("../src/lib/github-app");
    const r = await scanRepo("42", "acme/shop");
    assert.equal(r.findings.length, 3);
    assert.equal(r.commits, 3); assert.equal(r.files, 903, "all files, not the first 400"); assert.equal(r.complete, true);
    const by = (p: string) => r.findings.find((f) => f.provider === p)!;
    assert.deepEqual(by("openai").locations.map((l) => l.source).sort(), [`acme/shop:${deep}`, "acme/shop:src/a.ts"].sort(), "very long paths survive");
    assert.ok(by("anthropic").committed && !by("anthropic").locations[0].inHistory && by("anthropic").locations[0].commitSha, "a committed .env is an exposure, with the commit that added it");
    assert.ok(by("groq").locations[0].inHistory, "deleted from the files, found in history");
    for (const v of [inCode, inEnv, old]) assert.ok(!JSON.stringify(r).includes(v), "raw key never in the result");
  } finally { gh.close(); }
});

test("a GitHub failure is an error, never an empty 'no keys found'", async () => {
  const gh = new FakeGithub();
  try { gh.commit({ a: "x" }); const { scanRepo } = await import("../src/lib/github-app"); gh.down = true; await assert.rejects(scanRepo("42", "acme/shop")); } finally { gh.close(); }
});

test("when GitHub leaves the diffs out, every old version is still read, past 80 of them", async () => {
  const gh = new FakeGithub(); gh.noPatch = true;
  try {
    const old = fakeKey("gsk_", 52);
    gh.commit({ "big.txt": `GROQ_API_KEY=${old}\n` });
    for (let i = 0; i < 100; i++) gh.commit({ "big.txt": `version ${i}\n` });
    const { scanRepo } = await import("../src/lib/github-app");
    const r = await scanRepo("42", "acme/shop");
    assert.deepEqual(r.notes, []);
    assert.equal(r.findings.length, 1);
    assert.ok(r.findings[0].locations[0].inHistory && r.findings[0].locations[0].commitSha);
  } finally { gh.close(); }
});
