#!/usr/bin/env node
// KeyShift spend runner. Runs in YOUR CI with YOUR admin keys and sends KeyShift only: provider, the last characters of each key
// (as the provider's own key list shows them), the day, the dollar amount and the key's own spend limit if it has one. No key, no usage detail, no prompts.
//
// Env: KEYSHIFT_URL, KEYSHIFT_TOKEN, OPENAI_ADMIN_KEY and/or ANTHROPIC_ADMIN_KEY,
//      KEYSHIFT_DAYS = how many past days to send (default 3, max 30). Add --dry-run to print the totals without sending.
// Cost is read per key: OpenAI GET /v1/organization/costs?group_by=api_key_id, Anthropic GET /v1/organizations/analytics/cost?group_by[]=api_key_id.
// Spend the provider does not tie to a key (its playground, for example) is printed here and never put on a key.
const env = process.env, dry = process.argv.includes('--dry-run');
const days = Math.min(30, Math.max(1, Number(env.KEYSHIFT_DAYS || 3)));
const dayStr = (d) => d.toISOString().slice(0, 10);
const today = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
const start = new Date(today.getTime() - days * 86400000);
const num = (v) => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : 0; };
/** "sk-abc...wXyZ" -> "wXyZ": the characters the provider shows at the end of a key. */
const tailOf = (s) => /[.*\u2026]+([A-Za-z0-9_-]{3,})$/.exec(String(s ?? ''))?.[1].slice(-4) ?? null;

async function get(url, headers) {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
async function list(base, params, headers, cursor) {
  const out = []; let after;
  for (let i = 0; i < 100; i++) {
    const u = new URL(base); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    if (after) u.searchParams.set(cursor, after);
    const j = await get(u, headers); out.push(...(j.data ?? []));
    if (!j.has_more || !j.last_id) return out;
    after = j.last_id;
  }
  return out;
}

async function openai() {
  const h = { Authorization: `Bearer ${env.OPENAI_ADMIN_KEY}` }, api = 'https://api.openai.com/v1/organization', keys = new Map();
  for (const p of await list(`${api}/projects`, { limit: '100' }, h, 'after'))
    for (const k of await list(`${api}/projects/${encodeURIComponent(p.id)}/api_keys`, { limit: '100', owner_project_access: 'any' }, h, 'after')) keys.set(k.id, { tail: tailOf(k.redacted_value), name: k.name, cap: num(k.spend_limit?.threshold_amount) / 100 });
  const costs = []; let page;
  for (let i = 0; i < 100; i++) {
    const u = new URL(`${api}/costs`);
    u.searchParams.set('start_time', String(start.getTime() / 1000)); u.searchParams.set('end_time', String(today.getTime() / 1000));
    u.searchParams.set('bucket_width', '1d'); u.searchParams.set('limit', '31'); u.searchParams.append('group_by', 'api_key_id');
    if (page) u.searchParams.set('page', page);
    const j = await get(u, h);
    for (const b of j.data ?? []) for (const r of b.results ?? []) costs.push({ id: r.api_key_id ?? null, day: dayStr(new Date(num(b.start_time) * 1000)), usd: num(r.amount?.value) });
    if (!j.has_more || !j.next_page) break; page = j.next_page;
  }
  return { keys, costs };
}

async function anthropic() {
  const h = { 'x-api-key': env.ANTHROPIC_ADMIN_KEY, 'anthropic-version': '2023-06-01' }, api = 'https://api.anthropic.com/v1/organizations', keys = new Map();
  for (const k of await list(`${api}/api_keys`, { limit: '100' }, h, 'after_id')) keys.set(k.id, { tail: tailOf(k.partial_key_hint), name: k.name });
  const costs = []; let page;
  for (let i = 0; i < 100; i++) {
    const u = new URL(`${api}/analytics/cost`);
    u.searchParams.set('starting_at', start.toISOString()); u.searchParams.set('ending_at', today.toISOString());
    u.searchParams.set('time_bucket_width', '1d'); u.searchParams.set('limit', '1000'); u.searchParams.append('group_by[]', 'api_key_id');
    if (page) u.searchParams.set('page', page);
    const j = await get(u, { ...h, 'anthropic-beta': 'analytics-usage-cost-2026-08-24' });
    for (const r of j.data ?? []) costs.push({ id: r.group?.api_key_id ?? null, day: dayStr(new Date(r.starting_at)), usd: num(r.cost?.amount) / 100 }); // amounts are in cents
    if (!j.has_more || !j.next_page) break; page = j.next_page;
  }
  return { keys, costs };
}

const rows = [], caps = [], failures = [], unassigned = {};
async function run(provider, read) {
  try {
    const { keys, costs } = await read(), sums = new Map();
    for (const c of costs) {
      const k = c.id && keys.get(c.id);
      if (!k?.tail) { if (c.usd) unassigned[provider] = (unassigned[provider] ?? 0) + c.usd; continue; }
      sums.set(`${c.id}|${c.day}`, (sums.get(`${c.id}|${c.day}`) ?? 0) + c.usd);
    }
    // A key with no cost on a day really spent $0 that day: say so, or a later spike has nothing to be compared with.
    for (const k of keys.values()) if (k.cap > 0 && k.tail) caps.push({ provider, tail: k.tail, cap_usd: k.cap, period: 'monthly' }); // the key's own hard limit
    const used = new Set([...sums.keys()].map((x) => x.split('|')[0]));
    for (const id of used) for (let t = start.getTime(); t < today.getTime(); t += 86400000) {
      const day = dayStr(new Date(t));
      rows.push({ provider, tail: keys.get(id).tail, day, usd: Math.round((sums.get(`${id}|${day}`) ?? 0) * 10000) / 10000 });
    }
  } catch (e) { failures.push(`${provider}: ${e.message}`); }
}
if (env.OPENAI_ADMIN_KEY) await run('openai', openai);
if (env.ANTHROPIC_ADMIN_KEY) await run('anthropic', anthropic);
if (!env.OPENAI_ADMIN_KEY && !env.ANTHROPIC_ADMIN_KEY) failures.push('Set OPENAI_ADMIN_KEY and/or ANTHROPIC_ADMIN_KEY.');
for (const [p, usd] of Object.entries(unassigned)) console.log(`${p}: $${usd.toFixed(2)} was not tied to an API key by the provider. It is not sent.`);

if (dry) { console.table(rows); console.table(caps); }
else if (rows.length || caps.length) {
  if (!env.KEYSHIFT_URL || !env.KEYSHIFT_TOKEN) { console.error('Set KEYSHIFT_URL and KEYSHIFT_TOKEN.'); process.exit(1); }
  const r = await fetch(new URL('/api/ingest/spend', env.KEYSHIFT_URL), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.KEYSHIFT_TOKEN}` }, body: JSON.stringify({ rows, caps }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error('KeyShift answered', r.status, j.error ?? ''); process.exit(1); }
  console.log(`Sent ${j.saved} daily amount(s)${j.capsSaved ? ` and ${j.capsSaved} spend limit(s)` : ''}.` + (j.unmatched?.length ? ` These keys spend money but are not tracked in KeyShift yet: ${j.unmatched.join(', ')}.` : ''));
} else if (!failures.length) console.log('No API key had any cost in this period.');
for (const f of failures) console.error(f);
process.exit(failures.length ? 1 : 0);
