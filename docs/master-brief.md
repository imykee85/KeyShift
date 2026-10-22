# Keyshift: Master Brief

Hand-off document for Claude Code. Read this whole file before writing code. It holds the product, the decisions already made (and why), the exact rules to implement, the build order, and the acceptance tests.

---

## 0. Instructions for Claude Code

- Build in the order in section 9. Do not start a later phase until the earlier one passes its acceptance tests.
- **Phase 0 (the free public scanner) ships first and ships alone.** It needs no backend.
- Never write a raw secret value to disk, a database, a log, analytics, an error report or a URL. This is the product's core promise. If a change would break it, stop and ask.
- Prefer boring, well-known tools. Keep the dependency count low; every dependency is attack surface in a security product.
- After each phase: run the acceptance tests, summarise what changed in 5 lines or fewer, and list anything left undone.
- The owner (Mike) works from the Claude app and has no laptop. Keep setup steps doable from Claude Code on the web: no local-only tooling, and say plainly when a step needs a dashboard click (Stripe, Supabase, domain DNS) so he can do it.

---

## 1. Product in one paragraph

Keyshift finds every AI provider key a company runs (OpenAI, Anthropic, Gemini, OpenRouter, Groq, fal, Higgsfield and 20+ more) across env files, hosts and repos. It keeps an inventory of each key with where it lives and when it was last rotated, puts each on a rotation schedule with step-by-step playbooks, watches spend for spikes, and runs an incident mode when a host (Vercel, Railway, etc.) reports a breach. **Keyshift never stores a usable key.**

- **Price:** $99/month (Startup). Free tier: browser scanner + up to 5 tracked keys. Growth at $299/month later.
- **Customer:** startups and indie teams running agents and AI apps on Vercel, Railway, Render, Fly.io, Netlify, Supabase.
- **Why now:** hosts that store customer environment variables are now direct targets. When one is breached, every customer must rotate everything, and most don't know where all their keys are.
- **Dogfood target:** Mike's own app, Eclipse (several AI keys on Vercel and Railway). Run the product on it first.
- **Wedge:** GitGuardian and GitHub secret scanning find leaks in code. Doppler, Infisical and 1Password store and sync secrets. Cloud secret managers rotate their own credentials. Nobody combines AI-provider detection + rotation cadence + spend anomalies for a five-person team.

---

## 2. Non-negotiable principles

1. **Zero custody.** Raw secret values exist only in the user's browser tab or the customer's own infrastructure, and only for the moment of processing. Keyshift's servers receive: provider, SHA-256 fingerprint, prefix, last 4 characters, variable name, location, and dollar amounts.
2. **Provable privacy.** The public scanner must be one self-contained file with a Content-Security-Policy that blocks all network requests (`connect-src 'none'`), no third-party scripts, and no analytics on the scan page. A skeptical engineer reading the page source must be able to verify the "nothing leaves your browser" claim in under a minute. Publish the scanner source.
3. **Admin keys are out of scope for storage.** Usage and cost endpoints at OpenAI and Anthropic need organisation admin keys, which can manage other keys. Keyshift must never store them. Spend is pulled by a job running in the customer's own infrastructure (GitHub Action or small worker) that sends only daily dollar amounts to Keyshift.
4. **Auto-rotation also runs customer-side.** Keyshift sends the instruction; the customer's runner holds the admin key, creates the new key, writes it to the host, revokes the old one, and reports back the new fingerprint. Only build it per provider after checking that provider's current API docs. Do not promise it on the pricing page for providers without a key-management API.
5. **Don't alarm people on day one.** First scan is labelled "baseline". Default view shows AI keys only, with healthy keys hidden behind a toggle.
6. **Score exposure, not inventory size.** Having many keys is normal. Being shipped to the browser, hardcoded, overdue or spiking is not.

---

## 3. Lessons from the prototype review (do not repeat these mistakes)

A quick first draft of the public scanner (React + Tailwind + Babel from CDNs) was reviewed and rejected for these reasons. They are requirements now:

| Problem | Requirement |
|---|---|
| Loaded Tailwind, React and Babel from third-party CDNs (some unpinned) on a page where people paste live secrets. Any loaded script could read the textarea. | Single file, zero external scripts or fonts on the scan page, strict CSP. Pin and self-host anything else. |
| Score added 8 points per key and 5 per provider, so a clean server-side `.env` with 5 keys scored 60 ("Critical"). | Score the exposure signals in section 5.3. Key count adds nothing. |
| Only parsed `KEY=value` lines and matched the whole value. Missed JSON (`"apiKey": "sk-..."`) and keys mid-line in code. | Scan the full text with every pattern, then use the line only to find the variable name. |
| `export OPENAI_API_KEY=...` parsed the variable name as `export OPENAI_API_KEY`, so public-prefix detection failed. | Strip `export` and `const/let/var` before reading the name. |
| "Hardcoded" never triggered for pasted text. | Infer it from context (section 5.1). |
| "Show risky only" filter showed everything once score ≥ 30. | Filter on per-key risk, not the overall score. |
| Card said "AI keys" but counted Stripe, AWS and database URLs. | Split AI keys from other secrets everywhere. |
| Pasted secrets stayed in the textarea after scanning. | Clear it by default after the scan. |
| Clipboard call had no fallback; `alert()` used for feedback. | try/catch with select-text fallback; inline toast. |
| Share was text only; domain `keyshift.dev` hardcoded without owning it. | Downloadable image card; domain is a config value (section 11). |

---

## 4. Data model (Postgres / Supabase)

```sql
-- Rule zero: no raw secret value is ever written to this database.
create table orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan text not null default 'free',          -- free | startup | growth
  stripe_customer_id text,
  created_at timestamptz default now()
);
create table members (
  org_id uuid references orgs on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text not null default 'member',        -- owner | admin | member
  primary key (org_id, user_id)
);
create table keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs on delete cascade,
  provider text not null,
  label text not null,
  fingerprint text not null,                  -- sha256(value), computed client-side
  prefix text, last4 text not null,
  owner_id uuid references auth.users,
  rotation_days int not null default 7,
  last_rotated_at date,
  spend_cap_set boolean default false,
  status text not null default 'active',      -- active | revoked
  created_at timestamptz default now(),
  unique (org_id, fingerprint)
);
create table key_locations (
  id uuid primary key default gen_random_uuid(),
  key_id uuid not null references keys on delete cascade,
  host text not null,                         -- vercel | railway | github | local ...
  ref text not null,                          -- project + env, or repo + path
  var_name text,
  exposure text,                              -- public_prefix | hardcoded | null
  first_seen_at timestamptz default now(),
  last_seen_at timestamptz default now()
);
create table spend_daily (
  key_id uuid references keys on delete cascade,
  day date not null,
  usd numeric(12,4) not null,
  source text not null default 'manual',      -- manual | csv | runner
  primary key (key_id, day)
);
create table rotations (
  id uuid primary key default gen_random_uuid(),
  key_id uuid references keys on delete cascade,
  rotated_by uuid references auth.users,
  method text not null,                       -- manual | playbook | auto
  old_fingerprint text, new_fingerprint text,
  created_at timestamptz default now()
);
create table alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references orgs on delete cascade,
  key_id uuid references keys on delete cascade,
  kind text not null,                         -- spend_spike | rotation_due | exposure | incident
  severity text not null,                     -- info | warn | critical
  payload jsonb,
  sent_at timestamptz, acked_at timestamptz,
  created_at timestamptz default now()
);
create table integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references orgs on delete cascade,
  kind text not null,                         -- github_app | vercel | railway | slack | runner ...
  config jsonb not null default '{}',
  vault_secret_id uuid,                       -- Supabase Vault ref for any read-only token
  created_at timestamptz default now()
);

alter table keys enable row level security;
create policy "org members read keys" on keys for select
  using (org_id in (select org_id from members where user_id = auth.uid()));
-- Enable RLS and add equivalent policies on EVERY table. Writes go through
-- server routes that check the member's role. Test RLS with two orgs.
```

---

## 5. Core logic (implement exactly; port to TypeScript with unit tests)

### 5.1 Detection

Run on the **whole text**, not line by line. Resolve overlaps first-match-wins in this order, then apply the variable-name fallback.

```ts
export const DETECTORS = [
  { provider: 'anthropic',   pattern: /sk-ant-(?:api\d{2}|admin\d{2})-[A-Za-z0-9_\-]{20,}/g },
  { provider: 'openrouter',  pattern: /sk-or-v1-[a-f0-9]{64}/g },
  { provider: 'openai',      pattern: /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_\-]{20,}/g },
  { provider: 'openai',      pattern: /sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/g },
  { provider: 'groq',        pattern: /gsk_[A-Za-z0-9]{40,}/g },
  { provider: 'xai',         pattern: /xai-[A-Za-z0-9]{40,}/g },
  { provider: 'gemini',      pattern: /AIza[0-9A-Za-z_\-]{35}/g },
  { provider: 'replicate',   pattern: /r8_[A-Za-z0-9]{30,}/g },
  { provider: 'huggingface', pattern: /hf_[A-Za-z0-9]{30,}/g },
  { provider: 'perplexity',  pattern: /pplx-[A-Za-z0-9]{40,}/g },
  { provider: 'together',    pattern: /tgp_v1_[A-Za-z0-9_\-]{30,}/g },
  { provider: 'fireworks',   pattern: /fw_[A-Za-z0-9]{20,}/g },
  { provider: 'stripe',      pattern: /(?:sk|rk)_live_[A-Za-z0-9]{20,}/g },     // non-AI
  { provider: 'aws',         pattern: /AKIA[0-9A-Z]{16}/g },                    // non-AI
  { provider: 'github',      pattern: /(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{30,}/g }, // non-AI
  { provider: 'database',    pattern: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:'"@\/]+:[^\s'"@]+@[^\s'"]+/g }, // non-AI
  { provider: 'openai',      pattern: /sk-[A-Za-z0-9]{32,}/g },  // generic sk-: refine by variable name
];

// Variable-name fallback for providers without a fixed key format.
// Variable name must also contain KEY, TOKEN or SECRET; value length >= 16.
export const NAME_RULES: [RegExp, string][] = [
  [/ANTHROPIC|CLAUDE/, 'anthropic'], [/OPENROUTER/, 'openrouter'], [/OPENAI/, 'openai'],
  [/GEMINI|GOOGLE_(AI|GENAI|API)/, 'gemini'], [/GROQ/, 'groq'], [/XAI|GROK/, 'xai'],
  [/REPLICATE/, 'replicate'], [/(^|_)HF_|HUGGING/, 'huggingface'], [/ELEVEN/, 'elevenlabs'],
  [/(^|_)FAL(_|$)/, 'fal'], [/PERPLEXITY|PPLX/, 'perplexity'], [/DEEPSEEK/, 'deepseek'],
  [/MISTRAL/, 'mistral'], [/COHERE/, 'cohere'], [/TOGETHER/, 'together'],
  [/FIREWORKS/, 'fireworks'], [/HIGGSFIELD/, 'higgsfield'], [/RUNWAY/, 'runway'],
  [/STABILITY/, 'stability'], [/SUPABASE_SERVICE/, 'supabase'], [/STRIPE_SECRET/, 'stripe'],
];

export const PUBLIC_PREFIX = /^(NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|NUXT_PUBLIC_|PUBLIC_|GATSBY_)/;
export const PLACEHOLDER = /x{6,}|your[_-]?(api|key)|example|changeme|<[^>]*>|\.\.\./i;
```

**Per-finding steps**
1. Skip placeholders.
2. Find the line containing the match. Read the variable name with: optional `export`, then `NAME =` at line start (`.env` style), or `NAME: "…"` / `NAME = "…"` / `"NAME": "…"` (code and JSON). Strip `export`, `const`, `let`, `var`.
3. If a variable name maps through `NAME_RULES`, it overrides a generic `sk-` guess. Otherwise keep the format-based provider.
4. **exposure = `public`** if the variable name matches `PUBLIC_PREFIX`.
5. **exposure = `hardcoded`** if the match is not in env-file style (`NAME=value` at line start) and either the source filename has a code extension (`.js .ts .tsx .py .go .rb .json .yaml ...`) or the pasted text is clearly code (key sits inside quotes after `:` or `=` with other code on the line, e.g. `new OpenAI({ apiKey: "..." })`).
6. Compute `sha256(value)` in the browser. Keep: provider, fingerprint, prefix (the known format prefix only, e.g. `sk-proj`, never arbitrary characters), last4, variable name, line number, exposure. **Discard the raw value immediately.**
7. De-duplicate by fingerprint; merge locations.

Mark `isAI` false for stripe, aws, github, database, supabase. Show those under "Other secrets". They never count toward "AI keys found".

### 5.2 Rotation policy defaults
7 days for AI keys; 90 days for other secrets. Selectable: 1, 7, 14, 30, 60, 90 days.

### 5.3 Risk score per key (0–100)

| Signal | Points |
|---|---|
| No rotation date on record | +25 |
| Rotation overdue | +20, plus 1.5 per day overdue (cap 40 total) |
| Rotation due today or tomorrow | +8 |
| Public env prefix (shipped to browser) | +40 |
| Hardcoded in source | +30 |
| Same key on multiple hosts | +8 per extra host |
| AI key with no spend cap at the provider | +10 |
| Active spend spike (last 2 days) | +25 |

Cap 100. Levels: Critical ≥ 60, Elevated ≥ 30, Healthy < 30.

**Public scanner overall exposure score.** The scanner has no rotation or spend data, so it scores exposure only:
- Start at 0. For each key: public prefix +40, hardcoded +30 (take the larger if both, then +10 for the second).
- Overall score = min(100, highest single key score + 0.25 × sum of the other keys' scores).
- A clean server-side `.env` with any number of keys must score 0–15. Anything shipped to the browser must score at least 40.
- Card copy uses the level words Healthy / Elevated / Critical, but the first-scan label is "baseline", never "failed".

### 5.4 Spend spike rule

```ts
export function isSpike(history: number[], today: number, k = 4) {
  if (history.length < 7) return false;           // need a week of history
  const med = median(history.slice(-14));         // trailing 14 days
  const mad = median(history.slice(-14).map(v => Math.abs(v - med))) * 1.4826 || med * 0.25;
  return today > med + k * mad && today > 1.8 * med && today - med > 5;
}
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
```
Default `k = 4`; user sensitivity slider 2.5–7. A spike is "active" if flagged within the last 2 days.

### 5.5 Rotation playbook (zero downtime)
1. Create a new key at the provider; name it `<label>-<YYYYMMDD>`.
2. (Public-prefix keys only) Rename the variable without the public prefix and move the call into a server route or edge function.
3. Update the variable on every host where the key lives.
4. Redeploy every service that reads it.
5. Send one real request through production; confirm success.
6. Revoke the old key. Overlap should last minutes, not days.
7. (If no cap) Set a spend limit at the provider.
8. Mark rotated in Keyshift (writes a `rotations` row and resets the reminder).

Render as a **checklist with progress** on every key, the same pattern as incident mode.

**Host notes**

| Host | Where to update |
|---|---|
| Vercel | Project → Settings → Environment Variables. Production and Preview are separate; update both. |
| Railway | Service → Variables, then deploy the staged change. |
| Render | Service → Environment, then save and redeploy. |
| Fly.io | `fly secrets set NAME=value` (redeploys the app). |
| Netlify | Site configuration → Environment variables, then trigger a deploy. |
| Supabase | Edge Functions → Secrets. |
| Cloudflare | Workers → Settings → Variables and Secrets, or `wrangler secret put`. |
| GitHub | Remove from code, move to an env var or Actions secret. Git history keeps the old value, so treat it as leaked. |
| Local | `.env` file. Confirm `.env` is in `.gitignore`. |

**Provider tips**

| Provider | Tip |
|---|---|
| OpenAI | Use project keys (`sk-proj-`) with restricted permissions, one per service. Budgets: Settings → Limits. |
| Anthropic | One workspace per app so spend can be capped separately. |
| Google Gemini | Restrict the key to the Generative Language API in Google Cloud → Credentials. |
| OpenRouter | Give every key its own credit limit. |
| fal | Never call from the browser with a raw key; proxy through your server. |
| Replicate | Tokens can run any public model on your account; set a billing limit. |
| Hugging Face | Use fine-grained tokens. |
| Higgsfield / Runway | Credits are the spend; watch daily burn, keep keys server-side. |
| Supabase | Service role key bypasses RLS; never let it reach the browser. |
| Stripe | Prefer restricted keys (`rk_live_`). |
| AWS | Deactivate the old key, watch for errors for a day, then delete it. |

### 5.6 Incident mode
- User picks the breached host. List every secret stored there, sorted by exposure first, then 30-day spend.
- Show each key's other hosts (a key on two hosts is compromised on both; update everywhere before revoking).
- Tick off as rotated; progress bar; batch "record as rotated today".
- **Copy status update**, e.g.: `Incident update (Oct 22): Vercel reported unauthorised access to stored environment variables. We're rotating every secret held there. Progress: 3/5 rotated. Remaining: OPENAI_API_KEY, SUPABASE_SERVICE_ROLE_KEY.`
- Checklist beyond keys: database passwords and connection strings, unfamiliar provider usage in the past two weeks, deploy tokens and webhook secrets last.
- Do not state facts about a specific real incident unless the user supplies them. Keep the status text generic ("reported unauthorised access") and let the user edit.

### 5.7 Weekly Slack digest (Mondays 09:00 in the org's timezone)
```
Keyshift weekly · Oct 26
3 to rotate · 1 spend spike · 2 exposed

🔴 OPENAI_API_KEY (…f3Qa): $287 in one day vs $38 normal. Check usage, then rotate.
🔴 NEXT_PUBLIC_FAL_KEY (…9e2c): reachable from the browser. Rotate and move it server-side.
🟡 SUPABASE_SERVICE_ROLE_KEY (…Xw8s): 110 days past its 90-day policy.
```
Instant alerts for new spike and new exposure. Use incoming webhooks for v0.

---

## 6. Phase 0 spec: the free public scanner

**Goal:** the top of the funnel. "Paste your .env, see your exposure in 10 seconds, nothing leaves your browser."

**Deliverable:** one static HTML file (inline CSS and JS) plus a short `/how-it-works` section on the same page that explains the privacy design and links to the source.

**Hard requirements**
- `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">` (adjust only if a requirement forces it, and document why). Also send the same policy as a header on the host.
- No third-party scripts, fonts, images or analytics on this page. Page-view counting, if wanted, happens server-side with no scan data.
- Implements 5.1 detection and 5.3 scoring exactly. Unit-test with the fixtures in section 10.
- Inputs: textarea paste, file picker and drag-and-drop (2 MB cap per file, multiple files).
- Clears the textarea after scanning (checkbox, on by default). Keeps nothing in `localStorage`.
- Results: findings list (provider, variable, `prefix…last4`, flags). Default view shows only risky keys, with "Show all". AI keys and other secrets in separate sections.
- **Share card:** score, level, counts (AI keys found, shipped to browser, hardcoded) and provider names only. Never fingerprints, never last 4. Render to `<canvas>` and offer "Download image" (PNG) plus "Copy text" with a clipboard fallback. No `alert()`.
- Respects `prefers-color-scheme`; works at 360px width; keyboard accessible.
- Under the card: one clear call to action ("Track these keys and get rotation reminders") that links to the app waitlist or signup. This is the only outbound link.

**Don't:** call any API, load any remote resource, log scan contents to the console, or put findings in the URL.

---

## 7. Phase 1+ app spec

Screens (all already prototyped in an earlier single-file demo; rebuild properly):
1. **Overview:** summary stats (tracked, overdue, exposed, active spikes, 30-day AI spend), "needs attention" list sorted by risk, blast radius by host with "run breach drill", weekly digest preview.
2. **Scan:** same scanner as Phase 0, plus host and project/environment fields; "Add to inventory".
3. **Keys:** table with fingerprint, locations, rotation state, 30-day spend, trend sparkline, risk. Filters: needs attention, AI only, other secrets. Default: AI only, healthy hidden. Detail drawer with playbook checklist, owner, policy, last-rotated date, spend-cap flag, rotation log, remove.
4. **Spend:** per-key daily chart (spend, 14-day median, threshold, flagged days), manual entry, CSV import (`YYYY-MM-DD,amount`), sensitivity slider, spike log.
5. **Incident:** section 5.6.
6. **Settings:** org, members, default policies, Slack webhook, billing portal.

**Customer-side runner (spend feed):** small open-source GitHub Action / script. Customer stores their provider admin key as their own secret; the runner calls the provider's usage/cost endpoint once a day, and POSTs only `{key_label_or_fingerprint, day, usd}` to Keyshift with a per-org ingest token. Verify each provider's current usage endpoint and auth requirements from its docs before implementing; do not rely on memory.

---

## 8. Stack

- Next.js (App Router) + TypeScript, deployed on Vercel
- Supabase: Postgres, RLS, Auth, Vault (Vault only for per-org ingest tokens and any read-only tokens)
- Stripe Checkout + customer portal ($99/month, 5-key free tier enforced server-side)
- Resend for email; Slack incoming webhooks for v0
- Cron: nightly spike check, weekly digest
- Tests: Vitest for the logic in section 5; Playwright for the scanner page (including an assertion that it makes zero network requests during a scan)
- Secrets for Keyshift itself live in the host's env vars only and are rotated by Keyshift's own playbooks. Dogfood.

---

## 9. Build order

| Phase | What | Done when |
|---|---|---|
| **0** | Public scanner page (section 6) on a static host, with the CSP header | Section 10 fixtures pass; Playwright shows zero network requests; a stranger can verify the privacy claim from the page source |
| **0.5** | Pick and register the domain; point it at Phase 0; add a waitlist form (server-side, email only) | Page live on the real domain |
| **1** | Next.js app, Supabase auth, schema with RLS, port scanner + inventory + risk score + playbook checklists | Two test orgs cannot see each other's rows; scan → inventory works with fingerprints only |
| **2** | Stripe $99/month, free-tier cap, rotation reminder emails | Test-mode checkout upgrades an org; a free org is blocked at key 6 |
| **3** | Spend: manual and CSV entry, spike detection, chart, Slack digest and instant alerts | Seeded spike fires one Slack message |
| **4** | Customer-side runner for OpenAI and Anthropic spend (verify endpoints first) | Runner posts a day of spend; no admin key ever reaches Keyshift |
| **5** | Incident mode, host connectors (Vercel and Railway env **names** only), then the GitHub App | Connector lists variable names per project; no values stored |
| **6** | Customer-side auto-rotation runner, one provider at a time, only where an API exists | Logged rotation with new fingerprint reported back |

Launch after Phase 3 at the latest. Do not let the GitHub App block launch.

---

## 10. Acceptance fixtures (use obviously fake values; never real keys)

Build test strings by repeating filler characters to the lengths each pattern needs.

1. **Clean server `.env`** with `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY` in proper formats → 3 AI keys, 0 flagged, overall score ≤ 15, level Healthy.
2. **Public prefix:** `NEXT_PUBLIC_GEMINI_API_KEY=AIza…` → exposure `public`, score ≥ 40.
3. **`export` form:** `export VITE_OPENAI_KEY=sk-proj-…` → variable parsed as `VITE_OPENAI_KEY`, exposure `public`.
4. **Hardcoded in code:** `const client = new OpenAI({ apiKey: "sk-proj-…" })` pasted → exposure `hardcoded`.
5. **JSON:** `{"anthropicKey": "sk-ant-api03-…"}` → detected, provider anthropic.
6. **Placeholders:** `OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxx` and `your_api_key_here` → no findings.
7. **Name-only provider:** `FAL_KEY=<hex-and-colon format>` and `HIGGSFIELD_API_KEY=<40 chars>` → detected via `NAME_RULES`.
8. **Non-AI split:** a `STRIPE_SECRET_KEY=sk_live_…` and a `DATABASE_URL=postgresql://user:pass@host/db` → appear under "Other secrets", excluded from "AI keys found".
9. **Dedup:** the same key twice → one finding with two locations.
10. **Privacy:** after any scan, search the DOM, `localStorage`, `sessionStorage`, console output and network log for the raw test key → **not present**. Share card contains no fingerprint and no last 4.
11. **Spike:** 14 days around $38 (±15%) then $287 → flagged; the same history with $44 → not flagged; fewer than 7 days of history → never flagged.

---

## 11. Open items for the owner

- **Domain:** the earlier draft used `keyshift.dev`, which Mike does not own. Check availability (GoDaddy connector is available in the Claude app) and make the domain a single config constant.
- **Name:** run a trademark and app-store/GitHub name check on "Keyshift" before spending on branding.
- **Privacy policy and terms:** needed before taking payment. A short plain-language "what we store / never store" page is also a trust asset.
- **First users:** run the scanner on Eclipse (blur fingerprints, screenshot the card), post the free scanner, and onboard five teams by hand. Offer a 30-minute "rotation day" call to the first ten paying teams to learn which integrations to build next.
- **Incident content:** when a host or provider reports a breach, publish an incident-mode page for that host quickly. Take facts only from the provider's own statement, and link to it.

---

## 12. Later

Continuous scanning of host env vars, real-time usage polling where providers allow it, per-key spend caps managed from Keyshift, per-environment policies, SSO and audit log, team permissions.
