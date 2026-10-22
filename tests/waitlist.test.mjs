import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/waitlist.js';
const kv = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const post = (fields) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v); return new Request('https://usekeyshift.com/api/waitlist', { method: 'POST', body: fd }); };
const where = (res) => new URL(res.headers.get('location')).pathname;

test('stores email and date only, then thanks', async () => {
  const env = { WAITLIST: kv() };
  const res = await onRequestPost({ request: post({ email: ' Mike@Example.org ' }), env });
  assert.equal(res.status, 303); assert.equal(where(res), '/thanks');
  const saved = JSON.parse(env.WAITLIST.m.get('email:mike@example.org'));
  assert.deepEqual(Object.keys(saved).sort(), ['email', 'joined']);
});
test('joining twice keeps one row', async () => {
  const env = { WAITLIST: kv() };
  await onRequestPost({ request: post({ email: 'a@b.co' }), env });
  await onRequestPost({ request: post({ email: 'a@b.co' }), env });
  assert.equal(env.WAITLIST.m.size, 1);
});
test('bad email goes to the error page', async () => {
  const res = await onRequestPost({ request: post({ email: 'nope' }), env: { WAITLIST: kv() } });
  assert.equal(where(res), '/join-error');
});
test('honeypot is filled: nothing stored', async () => {
  const env = { WAITLIST: kv() };
  const res = await onRequestPost({ request: post({ email: 'bot@spam.io', website: 'x' }), env });
  assert.equal(where(res), '/thanks'); assert.equal(env.WAITLIST.m.size, 0);
});
test('KV not bound yet: error page, no crash', async () => {
  const res = await onRequestPost({ request: post({ email: 'a@b.co' }), env: {} });
  assert.equal(where(res), '/join-error');
});
