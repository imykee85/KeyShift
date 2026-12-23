import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { logic } from './load-logic.mjs';
const { scanText, overallScore, levelOf, isSpike } = logic;
const h = async (v) => createHash('sha256').update(v).digest('hex');
const r = (c, n) => c.repeat(Math.ceil(n / c.length)).slice(0, n); // filler: never a real key
const scan = (t, src = 'pasted') => scanText(t, src, h);

test('1 clean server .env scores Healthy', async () => {
  const f = await scan(`OPENAI_API_KEY=sk-proj-${r('Ab3', 40)}\nANTHROPIC_API_KEY=sk-ant-api03-${r('Cd4', 40)}\nGROQ_API_KEY=gsk_${r('Ef5', 44)}`);
  assert.equal(f.length, 3); assert.ok(f.every(x => x.isAI && !x.public && !x.hardcoded));
  assert.ok(overallScore(f) <= 15); assert.equal(levelOf(overallScore(f)), 'Healthy');
});
test('2 public prefix scores at least 40', async () => {
  const f = await scan(`NEXT_PUBLIC_GEMINI_API_KEY=AIza${r('Gh6', 35)}`);
  assert.ok(f[0].public); assert.ok(overallScore(f) >= 40);
});
test('3 export form keeps the real variable name', async () => {
  const f = await scan(`export VITE_OPENAI_KEY=sk-proj-${r('Ij7', 30)}`);
  assert.equal(f[0].locations[0].variable, 'VITE_OPENAI_KEY'); assert.ok(f[0].public);
});
test('4 key in code is hardcoded', async () => {
  const f = await scan(`const client = new OpenAI({ apiKey: "sk-proj-${r('Kl8', 30)}" })`);
  assert.ok(f[0].hardcoded);
});
test('4b code file extension marks hardcoded', async () => {
  const f = await scan(`key = "sk-proj-${r('Kl9', 30)}"`, 'app.py');
  assert.ok(f[0].hardcoded);
});
test('5 JSON is detected', async () => {
  const f = await scan(`{"anthropicKey": "sk-ant-api03-${r('Mn9', 30)}"}`);
  assert.equal(f[0].provider, 'anthropic');
});
test('6 placeholders are ignored', async () => {
  const f = await scan(`OPENAI_API_KEY=sk-${'x'.repeat(40)}\nOPENAI_API_KEY=your_api_key_here\nGROQ_API_KEY=<your-key>`);
  assert.equal(f.length, 0);
});
test('7 name-only providers', async () => {
  const f = await scan(`FAL_KEY=${r('3f9a1c7e', 36)}:${r('b5d20e4f', 32)}\nHIGGSFIELD_API_KEY=${r('Qr2St', 40)}`);
  assert.deepEqual(f.map(x => x.provider).sort(), ['fal', 'higgsfield']);
});
test('8 non-AI secrets are split out', async () => {
  const f = await scan(`STRIPE_SECRET_KEY=sk_live_${r('Uv3', 30)}\nDATABASE_URL=postgresql://user:Hq7vRz2@db.acme.net/db`);
  assert.equal(f.length, 2); assert.ok(f.every(x => !x.isAI));
});
test('9 the same key twice is one finding with two locations', async () => {
  const k = `sk-proj-${r('Wx4', 30)}`;
  const f = await scan(`A_OPENAI_KEY=${k}\nB_OPENAI_KEY=${k}`);
  assert.equal(f.length, 1); assert.equal(f[0].locations.length, 2);
});
test('10 findings never contain the raw value', async () => {
  const k = `sk-proj-${r('Yz5', 30)}`;
  const f = await scan(`OPENAI_API_KEY=${k}`);
  assert.ok(!JSON.stringify(f).includes(k)); assert.equal(f[0].last4, k.slice(-4));
});
test('11 spike rule', () => {
  const hist = [38, 40, 35, 42, 37, 39, 36, 41, 38, 34, 43, 37, 40, 38];
  assert.ok(isSpike(hist, 287)); assert.ok(!isSpike(hist, 44)); assert.ok(!isSpike(hist.slice(0, 5), 287));
});
test('prefix is a known format prefix only', async () => {
  const f = await scan(`OPENAI_API_KEY=sk-proj-${r('Ab3', 40)}\nFAL_KEY=${r('3f9a1c7e', 40)}`);
  assert.equal(f.find(x => x.provider === 'openai').prefix, 'sk-proj');
  assert.equal(f.find(x => x.provider === 'fal').prefix, null);
});
test('many clean keys never raise the score', async () => {
  const lines = Array.from({ length: 12 }, (_, i) => `SVC${i}_OPENAI_API_KEY=sk-proj-${r('Q' + i + 'w', 40)}`).join('\n');
  assert.equal(overallScore(await scan(lines)), 0);
});
test('public and hardcoded together score 50', async () => {
  const f = await scan(`const NEXT_PUBLIC_OPENAI_KEY = "sk-proj-${r('Pp1', 30)}";`);
  assert.ok(f[0].public && f[0].hardcoded); assert.equal(overallScore(f), 50);
});
