#!/usr/bin/env node
// Keyshift spend runner. Runs in YOUR CI with YOUR admin keys and sends Keyshift only daily dollar totals.
// Nothing else leaves: no key, no usage detail, no prompts.
//
// Env: KEYSHIFT_URL, KEYSHIFT_TOKEN, OPENAI_ADMIN_KEY and/or ANTHROPIC_ADMIN_KEY,
//      KEYSHIFT_KEY_OPENAI / KEYSHIFT_KEY_ANTHROPIC = the label of that key in Keyshift (default OPENAI_API_KEY / ANTHROPIC_API_KEY),
//      KEYSHIFT_DAYS = how many past days to send (default 3, max 31). Add --dry-run to print the totals without sending.
// NOT VERIFIED against live provider docs (they were unreachable when this was written): OpenAI GET /v1/organization/costs and
// Anthropic GET /v1/organizations/cost_report. Answers are read defensively; check one --dry-run against your provider bill.
const env = process.env, dry = process.argv.includes('--dry-run');
const days = Math.min(31, Math.max(1, Number(env.KEYSHIFT_DAYS || 3)));
const dayStr = (d) => d.toISOString().slice(0, 10);
const start = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) - days * 86400000);
const num = (v) => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : 0; };

async function get(url, headers) {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function openai() {
  const totals = {}; let page;
  for (let i = 0; i < 20; i++) {
    const u = new URL('https://api.openai.com/v1/organization/costs');
    u.searchParams.set('start_time', String(Math.floor(start.getTime() / 1000)));
    u.searchParams.set('bucket_width', '1d'); u.searchParams.set('limit', String(days + 1));
    if (page) u.searchParams.set('page', page);
    const j = await get(u, { Authorization: `Bearer ${env.OPENAI_ADMIN_KEY}` });
    for (const b of j.data ?? []) {
      const day = dayStr(new Date(num(b.start_time) * 1000));
      for (const r of b.results ?? []) totals[day] = (totals[day] ?? 0) + num(r.amount?.value ?? r.amount);
    }
    if (!j.has_more || !j.next_page) break; page = j.next_page;
  }
  return totals;
}

async function anthropic() {
  const totals = {}; let page;
  for (let i = 0; i < 20; i++) {
    const u = new URL('https://api.anthropic.com/v1/organizations/cost_report');
    u.searchParams.set('starting_at', start.toISOString());
    u.searchParams.set('ending_at', new Date().toISOString());
    if (page) u.searchParams.set('page', page);
    const j = await get(u, { 'x-api-key': env.ANTHROPIC_ADMIN_KEY, 'anthropic-version': '2023-06-01' });
    for (const b of j.data ?? []) {
      const day = dayStr(new Date(b.starting_at));
      // Anthropic reports cost in the lowest currency unit (cents) as a decimal string.
      for (const r of b.results ?? []) totals[day] = (totals[day] ?? 0) + num(r.amount?.value ?? r.amount) / 100;
    }
    if (!j.has_more || !j.next_page) break; page = j.next_page;
  }
  return totals;
}

const rows = [];
const add = (key, totals) => { for (const [day, usd] of Object.entries(totals)) if (day < dayStr(new Date())) rows.push({ key, day, usd: Math.round(usd * 10000) / 10000 }); };
const failures = [];
if (env.OPENAI_ADMIN_KEY) try { add(env.KEYSHIFT_KEY_OPENAI || 'OPENAI_API_KEY', await openai()); } catch (e) { failures.push('OpenAI: ' + e.message); }
if (env.ANTHROPIC_ADMIN_KEY) try { add(env.KEYSHIFT_KEY_ANTHROPIC || 'ANTHROPIC_API_KEY', await anthropic()); } catch (e) { failures.push('Anthropic: ' + e.message); }
if (!env.OPENAI_ADMIN_KEY && !env.ANTHROPIC_ADMIN_KEY) failures.push('Set OPENAI_ADMIN_KEY and/or ANTHROPIC_ADMIN_KEY.');

if (dry) console.table(rows);
else if (rows.length) {
  if (!env.KEYSHIFT_URL || !env.KEYSHIFT_TOKEN) { console.error('Set KEYSHIFT_URL and KEYSHIFT_TOKEN.'); process.exit(1); }
  const r = await fetch(new URL('/api/ingest/spend', env.KEYSHIFT_URL), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.KEYSHIFT_TOKEN}` }, body: JSON.stringify({ rows }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error('Keyshift answered', r.status, j.error ?? ''); process.exit(1); }
  console.log(`Sent ${j.saved} day(s).` + (j.unmatched?.length ? ` No key labelled ${j.unmatched.join(', ')} in Keyshift.` : ''));
}
for (const f of failures) console.error(f);
process.exit(failures.length ? 1 : 0);
