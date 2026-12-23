// What people pay for: real keys are found, ordinary code is left alone. The same cases run against the app's rules and the homepage's.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { scanText } from "../src/lib/core/detect";
import { logic } from "./load-logic.mjs";
import { fakeKey } from "./fake-github";

const h = async (v: string) => createHash("sha256").update(v).digest("hex");
const engines: [string, typeof scanText][] = [["app", scanText], ["homepage", (logic as unknown as { scanText: typeof scanText }).scanText]];
const hex = (n: number) => randomBytes(n).toString("hex");
const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"service_role","ref":"q1w2"}').toString("base64url")}.${hex(20)}`;

const REAL: [string, string, string][] = [
  ["openai", "OPENAI_API_KEY", fakeKey("sk-proj-", 148)], ["openai", "OPENAI_API_KEY", fakeKey("sk-svcacct-", 120)], ["anthropic", "ANTHROPIC_API_KEY", fakeKey("sk-ant-api03-", 95)],
  ["openrouter", "OPENROUTER_API_KEY", "sk-or-v1-" + hex(32)], ["groq", "GROQ_API_KEY", fakeKey("gsk_", 52)], ["xai", "XAI_API_KEY", fakeKey("xai-", 80)], ["gemini", "GEMINI_API_KEY", fakeKey("AIza", 35)],
  ["replicate", "REPLICATE_API_TOKEN", fakeKey("r8_", 37)], ["huggingface", "HF_TOKEN", fakeKey("hf_", 34)], ["perplexity", "PERPLEXITY_API_KEY", fakeKey("pplx-", 48)], ["elevenlabs", "ELEVENLABS_API_KEY", "sk_" + hex(24)],
  ["elevenlabs", "ELEVENLABS_API_KEY", hex(16)], ["deepseek", "DEEPSEEK_API_KEY", "sk-" + hex(16)], ["mistral", "MISTRAL_API_KEY", fakeKey("", 32)], ["cohere", "COHERE_API_KEY", fakeKey("", 40)],
  ["fal", "FAL_KEY", `${hex(4)}-${hex(2)}-${hex(2)}-${hex(2)}-${hex(6)}:${hex(16)}`], ["supabase", "SUPABASE_SERVICE_ROLE_KEY", jwt], ["stripe", "STRIPE_SECRET_KEY", fakeKey("sk_live_", 99)],
  ["aws", "AWS_ACCESS_KEY_ID", "AKIA" + fakeKey("", 40).toUpperCase().slice(0, 16)], ["github", "GH_TOKEN", fakeKey("ghp_", 36)], ["database", "DATABASE_URL", `postgresql://app:${fakeKey("", 20)}@ep-cool.eu.neon.tech/main`],
];
const SHAPES: [string, string, (n: string, v: string) => string][] = [
  ["env", ".env", (n, v) => `# c\n${n}=${v}\n`], ["quoted env", ".env.local", (n, v) => `export ${n}="${v}"\n`], ["js", "a.ts", (n, v) => `const ${n} = "${v}";\n`], ["json", "a.json", (n, v) => `{\n  "${n}": "${v}",\n  "x": 1\n}`], ["yaml", "a.yml", (n, v) => `env:\n  ${n}: ${v}\n`], ["python", "a.py", (n, v) => `${n} = '${v}'\n`],
];
const HARMLESS: [string, string, string][] = [
  ["schema", "env.ts", "export const env = z.object({\n  OPENAI_API_KEY: z.string().min(1).optional(),\n  ANTHROPIC_API_KEY: z.string().startsWith('sk-ant-api03-'),\n})"],
  ["reads the environment", "cfg.ts", "const c = {\n  OPENAI_API_KEY: process.env.OPENAI_API_KEY,\n  GROQ_API_KEY: import.meta.env.VITE_GROQ_KEY_2\n}"],
  ["python settings", "cfg.py", "OPENAI_API_KEY = os.environ['OPENAI_API_KEY']\nCOHERE_API_KEY = settings.cohere_api_key_v2\nMISTRAL_API_KEY = get_secret_value(MISTRAL)"],
  ["local databases", "docker-compose.yml", "DATABASE_URL: postgres://postgres:postgres@localhost:5432/app\nB: postgresql://user:password@db:5432/app\nC: redis://default:s3cretpw9@127.0.0.1:6379"],
  ["CI secrets", "ci.yml", "  OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}\n  ANTHROPIC_API_KEY: $ANTHROPIC_API_KEY"],
  ["type", "t.ts", "interface E {\n  ELEVENLABS_API_KEY: string|undefined;\n  readonly OPENAI_API_KEY?: string\n}"],
  ["secret manager", "v.yml", "OPENAI_API_KEY: projects/123456/secrets/openai/versions/latest\nGROQ_API_KEY: op://vault/groq/credential1\nXAI_API_KEY: arn:aws:secretsmanager:us-east-1:1234:secret:x"],
  ["filler", ".env.example", "OPENAI_API_KEY=sk-your-api-key-here-000000000000000000\nA_OPENAI_KEY=sk-1234567890abcdef1234567890abcdef\nANTHROPIC_API_KEY=sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxx\nGROQ_API_KEY=gsk_placeholder0000placeholder0000placeholder00"],
  ["other settings", ".env", "OPENAI_KEY_ID=production-main-key\nELEVENLABS_TOKEN_URL=https://api.elevenlabs.io/v1/token2\nANTHROPIC_MAX_TOKENS=8192"],
];
for (const [name, scan] of engines) {
  test(`${name}: finds every supported kind of key in every common file shape`, async () => {
    for (const [provider, n, v] of REAL) for (const [shape, file, make] of SHAPES) {
      const f = await scan(make(n, v), file, h);
      assert.equal(f.length, 1, `${provider} in ${shape}: found ${f.length}`);
      assert.equal(f[0].provider, provider, `${provider} in ${shape}`); assert.equal(f[0].fingerprint, await h(v), `${provider} in ${shape}: exact value`);
    }
  });
  test(`${name}: raises no alarm on ordinary code`, async () => { for (const [what, file, t] of HARMLESS) assert.deepEqual((await scan(t, file, h)).map((f) => `${f.provider}:${f.locations[0].line}`), [], what); });
  test(`${name}: a Firebase web key is listed as meant to be public, a Gemini key in the browser is not`, async () => {
    const [w] = await scan(`const c = {\n apiKey: "${fakeKey("AIza", 35)}",\n authDomain: "x.firebaseapp.com" }`, "fb.ts", h);
    assert.equal(w.provider, "google"); assert.ok(!w.public && !w.hardcoded);
    const [g] = await scan(`NEXT_PUBLIC_GEMINI_API_KEY=${fakeKey("AIza", 35)}`, ".env", h);
    assert.equal(g.provider, "gemini"); assert.ok(g.public);
  });
}
