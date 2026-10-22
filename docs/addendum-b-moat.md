# Keyshift Addendum B: Moat, Real-Time Controls and Fundability

Companion to `keyshift-master.md` and `keyshift-incident-addendum.md` (Addendum A). Read both first. This file **adds** to them. The only rule it relaxes is a narrow, opt-in exception to the public scanner's no-network rule (section 3.4).

---

## 0. Instructions for Claude Code

- This addendum is about defensibility, not breadth. Build in the order in section 10 and stop at each gate.
- Zero custody is unchanged: no raw secret value is ever stored, logged, transmitted or placed in a URL by Keyshift's servers. The one place a derived value leaves the browser is the opt-in leak check in section 3, and it sends a 5-character hash prefix only.
- Several items depend on facts that change (provider APIs, config file locations, competitor features, legal constraints). **Verify each against current documentation before building. Do not rely on memory or on the lists in this file.** When something can't be verified, build the manual or declared version and label it as such in the UI.
- Summarise after each phase in 5 lines or fewer and list what's unverified.

---

## 1. Why this addendum exists

A critique of the MVP found four gaps that a security-literate reader, or an investor, would spot quickly:

1. **Spend alerts are too slow to stop abuse.** Provider usage data typically arrives hours or a day late, while a leaked key can be drained in minutes. Alerting after the fact has value, but the controls that actually limit loss are a **hard cap at the provider** and, optionally, a **kill switch in the request path**.
2. **There is no data asset.** A scanner and a checklist can be copied. A growing corpus and a trusted dataset cannot be copied quickly.
3. **The scanner misses where AI keys live now.** Developers put keys in agent and MCP configuration files and shell profiles, where any tool with file or shell access can read them.
4. **There is no clear reason a budget-holder pays.** Compliance evidence and a worst-case-loss number give one.

The theme: **"Spend is the only ground truth that a key is being abused, and agents are multiplying keys faster than anyone can track. Keyshift finds them, caps them, and tells you what to rotate when something upstream gets hit."**

A reasoned guess, not a verified claim: the best-known tools in adjacent areas (code secret scanning, secret storage and sync, cloud secret managers) are not built around AI-provider keys plus spend. **Phase B0 verifies this** before anything is pitched.

---

## 2. Principles specific to this addendum

1. **Say what the control does and does not prove.** "Not found in known leaks" is never "safe". "Cap set" is never "protected" unless it was verified.
2. **Verified beats declared beats unknown.** Every control state shows its provenance and its age.
3. **Never use someone else's leaked key.** Keyshift never calls a provider with a key it did not receive from its own customer, and never "validates" leaked keys by trying them. That would be unauthorised access.
4. **Hashes only in any corpus.** No raw leaked secret is stored or republished.
5. **The product must model the hygiene it preaches.** Keyshift's own CLI, packages and pipeline must be an example of supply-chain care (section 4.5).

---

## 3. Feature 1: Known-leak check ("Have I Been Pwned for AI keys")

### 3.1 What it does
A user can check whether the value of a key appears in a corpus of **known-exposed key hashes**, without Keyshift ever learning which key they checked.

### 3.2 Protocol (k-anonymity range query)
1. In the browser or CLI, compute `h = lowercase hex SHA-256(key)`. (64 hex characters.)
2. Send **only** `prefix = h[0:5]`: `GET /api/leak/v1/range/{prefix}`.
3. The server returns every stored suffix `h[5:64]` for that prefix, one per line, as `text/plain`. An optional header `Add-Padding: true` returns extra random decoy suffixes so the response size doesn't reveal the bucket size.
4. The client compares `h[5:64]` against the returned suffixes **locally**.
5. Responses are cacheable at a CDN (`Cache-Control: public, max-age=300`). A CDN or server only ever sees a 5-character prefix.
6. Do **not** log request prefixes together with IPs. Do not set cookies. Rate-limit by IP in memory only.

### 3.3 Results copy (exact semantics)
- **Found:** "This key appears in a list of publicly exposed keys. Treat it as exposed and rotate it now."
- **Not found:** "Not found in our list. That does **not** mean the key is safe. The list only covers exposures we know about."
- Never say "safe", "clean" or "secure" for a not-found result.

### 3.4 Public scanner rules (exception to master section 6)
- The default scan stays **zero network**, with the CSP from the master (`connect-src 'none'`).
- The leak check is a **separate, opt-in button** after the scan: "Check against known leaks". A short disclosure sits next to it: "Sends only the first 5 characters of a one-way hash. Never the key."
- The CSP changes to allow `connect-src` to **exactly one origin**: the leak API origin. Nothing else.
- Playwright must prove: (a) no request is made during or after a scan until the button is clicked; (b) clicking sends exactly one request per unique key whose path contains exactly 5 hex characters and nothing else (no headers carrying key material, no body, no query string).
- The share card never shows hashes or last 4. It may say "N keys found in known-leak list".

### 3.5 The corpus: sourcing and legal guardrails
Entries are hashes only:

```sql
create table leak_corpus (
  hash_prefix char(5) not null,
  hash_suffix char(59) not null,
  first_seen date not null,
  source_class text not null,   -- public_repo | paste | partner | user_reported
  primary key (hash_prefix, hash_suffix)
);
create index on leak_corpus (hash_prefix);
```

- **Legal review before any collection** (terms of service of each source, computer-misuse law, data-protection law). Do not start collecting until the owner confirms review. Prefer partnerships and opt-in sources.
- Any ingestion pipeline hashes values **in memory** and never persists the raw string. No raw value in logs, queues or error reports.
- Never validate, test or call a provider with a collected key.
- `user_reported`: a customer may opt in to contribute the fingerprint of a key they declared publicly exposed in an incident (Addendum A). Opt-in per key, default off, revocable. Contributing a hash for a key that is already revoked is harmless and still useful for catching reuse.
- Corpus quality metrics to track: size, growth per week, hit rate in customer scans, false-positive reports (should be near zero because the match is on the full hash).
- Known limitation, to state on the page: providers already revoke some keys found in public code repositories through their own programs, so the value of this check is mostly for exposures outside those channels. **Verify the current state of provider revocation programs before making any claim about it.**

### 3.6 In-app use
- Run automatically (server-side, k-anonymity as well) at inventory add time, only for orgs that turned it on. An org setting, default **on** with the same disclosure.
- Matches create an `exposure` alert with state "found in known-leak list" and open a pre-filled incident (Addendum A, source kind `vendor` or `host` as appropriate).

---

## 4. Feature 2: Agent and developer-machine scanner (CLI)

### 4.1 The gap
AI keys increasingly live in agent and MCP configuration and in shell profiles on developer machines, readable by any tool or agent with file or shell access in that location. A browser can't read those files; a local CLI can.

### 4.2 What the CLI does
`npx keyshift scan [path]` (plus a single-file binary later) scans locally and prints a report. By default it makes **zero network calls**. `--push` (requires login) uploads **fingerprints and metadata only**.

It checks (best effort, **verify each tool's current config locations from its own docs; they change, and this list will go stale**):
- Project env files: `.env*`, docker-compose files, CI config.
- MCP and agent configs: project and user-level MCP config files for the tools in use, desktop AI app configs, AI coding tool settings (for example Claude Code, Cursor, VS Code, Zed, Codex and Gemini CLI settings).
- Shell profiles and tool credential files: `~/.zshrc`, `~/.bashrc`, `~/.profile`, `~/.zprofile`, fish config, `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`.
- Whether the file is world-readable (permissions looser than owner-only).
- Whether an env file is covered by `.gitignore`, and whether it is tracked in git.
- Whether a key is written **inline** in an MCP config's `env` block versus referenced indirectly.

### 4.3 Findings and flags
Reuse the master's finding schema, plus:

```sql
alter table key_locations
  add column tool text,                 -- cursor | claude_desktop | claude_code | zed | shell | ...
  add column agent_readable boolean default false,   -- readable by an agent with file/shell access in that scope
  add column file_mode text,            -- e.g. '0644'
  add column git_tracked boolean;
```
- `context = 'local_dev'` (Addendum A).
- New flags: **agent-readable inline key**, **world-readable file**, **tracked in git**.
- Add to the risk score: agent-readable inline key +20, world-readable +10, git-tracked +30 (cap total at 100).

### 4.4 Advice (rule-based, shown per finding)
- Keep keys out of directories an agent can freely read; inject at runtime from a secret store or environment instead of inline.
- One key per tool or per project, with a spend cap.
- Never paste keys into prompts or chat.
- Where the tool supports deny rules or hooks for reading env files, enable them (check the tool's current docs for the mechanism).

### 4.5 Supply-chain hygiene for Keyshift itself (non-negotiable)
Keyshift ships a tool that people run on machines full of secrets. It must be beyond reproach:
- Open source, MIT or similar.
- Minimal dependencies (target: none at runtime). Pin every dependency by hash. Commit the lockfile and review every lockfile diff.
- Publish with provenance attestation and 2FA-protected publishing accounts; sign release binaries and publish checksums.
- Pin CI actions to commit SHAs; give CI tokens least privilege; no install scripts.
- A `SECURITY.md` with a contact and a disclosure process; a public `docs/privacy-design.md` that explains in one page what the CLI reads, what it prints and what `--push` sends.
- CI test: the CLI run against fixtures with network access blocked must succeed; with `--push` it must send only the documented fields.

---

## 5. Feature 3: Hard-cap verification and the worst-case-loss number

### 5.1 Data model

```sql
alter table keys
  add column cap_status text not null default 'unknown',  -- verified | declared | unknown | none
  add column cap_usd numeric(12,2),
  add column cap_period text,                             -- daily | monthly | total
  add column cap_verified_at timestamptz,
  add column cap_source text;                             -- runner | manual
```
(This replaces the earlier boolean `spend_cap_set`. Migrate: true → `declared`, false → `unknown`.)

### 5.2 States
- **verified:** read from the provider by the customer-side runner (section 5.3), checked within the last 7 days.
- **declared:** the user says a cap exists. Re-confirmation requested every 30 days; after that it decays to `unknown`.
- **none:** the user or runner confirms no cap exists.
- **unknown:** no information.

### 5.3 Verification
- Reuse the customer-side runner from the master (Phase 4). Where a provider's current API exposes budget or limit settings, the runner reads them and reports only `{key_label_or_fingerprint, cap_usd, period}`. **Check each provider's current docs; many may not expose this and then stay `declared`.** Never store an admin key on Keyshift's servers.
- Show the freshness of every spend figure ("data as of ...").

### 5.4 Worst-case loss (new Overview headline)
```
exposure_ceiling = sum over AI keys of:
    cap_usd normalised to a monthly figure   if cap_status in (verified, declared)
    UNBOUNDED                                if cap_status in (none, unknown)
```
Display: "**Worst-case loss if every key leaked: $X**" and, if any are unbounded, "**+ N keys with no known cap**". Never display a single number when any key is unbounded, because that would understate the risk.

### 5.5 Suggested cap
`suggested_cap = ceil(1.5 × (p95 of daily spend over the last 30 days) × 30)`, rounded up to a clean figure, shown only when at least 14 days of spend exist. Label it a suggestion.

### 5.6 Alert wording
Replace "spend spike detected" with time-aware copy: "Yesterday's spend was $X vs a $Y normal. Usage data can be up to a day old." No claim of real-time detection.

### 5.7 Score changes
Replace the master's "+10 no spend cap" with: `unknown`/`none` +15; `declared` +5; `verified` 0.

---

## 6. Feature 4: Compliance evidence

### 6.1 Tamper-evident audit log
```sql
create table audit_events (
  id bigserial primary key,
  org_id uuid not null references orgs on delete cascade,
  actor uuid references auth.users,
  kind text not null,          -- key_added | rotated | policy_changed | cap_changed | incident_opened | incident_closed | export_generated
  subject jsonb not null,      -- ids, labels, fingerprints, dates. Never raw values.
  created_at timestamptz not null default now(),
  prev_hash text not null,     -- hash of the previous event for this org ('' for the first)
  hash text not null           -- sha256(prev_hash || canonical_json(this row without hash))
);
-- Append-only: revoke UPDATE and DELETE from application roles; enforce with a trigger.
```
A `verifyChain(org)` function recomputes and reports the first broken link.

### 6.2 Export
- Time range selector. Output as **PDF and CSV**.
- Contents: key inventory with fingerprints, rotation history and policy adherence percentage, caps with state and verification dates, open and closed incidents with time-to-resolution, owners, and the audit chain's verification result.
- **No raw secrets, ever.**
- Wording: "Evidence to support your own security questionnaires and audits." Never claim that Keyshift or the customer is "SOC 2 compliant" or "certified". Do not cite specific control numbers unless an auditor has confirmed the mapping. Add a footer: "Generated by Keyshift. Not an audit opinion."

### 6.3 Pricing hook
Evidence export and the audit log belong in the Growth tier (master section 8, $299).

---

## 7. Feature 5: Control plane and gateway (later, gated)

**Vision:** one key per agent or service, a budget on each, and a way to stop one without breaking the rest.

**Architecture:**
- **Data plane in the customer's infrastructure.** A small, open-source, self-hosted gateway that holds the keys and enforces per-agent budgets and a kill switch. Keyshift never holds the keys.
- **Control plane = Keyshift.** Fingerprints, policies, budgets, spend numbers, alerts and incidents.

**Build or integrate:** start by **integrating** with existing gateways, so a gateway can report usage numbers to Keyshift and receive budget and kill-switch decisions. Only build a gateway if customers ask and none fits.

**Design constraints if built:** minimal dependencies, signed releases, content never leaves the customer's infrastructure, configurable fail-open or fail-closed, and clear docs that a gateway holding many keys is itself a concentrated target.

**Gate:** do not start until at least 10 customers have asked for it and the owner approves.

---

## 8. Research spike: canary keys (time-boxed, not a product)

Question: can a deliberately limited key planted in an environment reveal that someone *tried* to use it?
- Time-box to two days.
- Test only with the owner's own provider accounts and **within each provider's terms**. Do not place bait keys in public locations.
- Find out whether the provider's dashboard or logs show blocked or failed requests made with a limited key. If they don't, drop the idea.
- Deliverable: `docs/canary-findings.md` with what was tested, what the provider showed, and a go or no-go. Do not add canary features to the product on a "go" without the owner's approval.

---

## 9. Traction instrumentation (privacy-safe) and the pitch file

Privacy outranks metrics. The scan page sends no telemetry (master section 6), so scan counts are **not** collected by default. Measure instead:
- Unique visitors and referrers from aggregated server logs (no IP retention).
- Call-to-action clicks, waitlist sign-ups, account sign-ups.
- Activation: first key tracked. Habit: rotations recorded, incidents declared, caps verified, week-4 retention.
- Revenue: free to paid conversion, Growth upgrades.
- Optional: an unchecked-by-default "Help us count scans (sends the number 1)" box after a scan. Document the tradeoff in the code comment.

Create `docs/pitch.md` (kept current, short) with: one-liner, problem, why now, product, moat (leak corpus, agent-config coverage, verified controls), traction (real numbers only, with dates), competitors, risks, and a use-of-funds outline. **Fill traction with real numbers only. Never estimate or invent.**

### Risks to state plainly in the pitch file
- The core category may be absorbed by established secret-management or code-scanning vendors adding AI-key detection.
- AI providers may improve their own caps, scoped keys and automatic revocation.
- A small-team price point limits revenue per customer; the platform story (section 7) depends on demand that has to be shown.
- A security vendor must earn trust; one incident in Keyshift's own pipeline would be severe, hence section 4.5.
- The leak corpus carries legal and reputational risk if sourced carelessly.

### Suggested early milestones (owner to adjust)
Twenty scans by people outside the owner's circle, five design partners using the app, three paying customers, one documented case where Keyshift caught a real spike or exposure. These are suggestions for tracking, not claims.

---

## 10. Build order (extends master section 9 and Addendum A)

| Phase | What | Gate |
|---|---|---|
| **B0** | Competitor sweep: `docs/competitors.md` listing 8–12 adjacent products (code secret scanning, secret storage and sync, cloud secret managers, AI gateways, AI spend tools) with current AI-key features, pricing, and **source links and the date checked**. Also verify provider facts used in section 3.5 and 5.3 (revocation programs; budget/limit APIs). Set up measurement (section 9). | Owner reads the sweep and confirms the wedge still holds |
| **B1** | Cap model, worst-case-loss number, time-aware alert copy, score changes (section 5). Fits in the app (master Phase 1–3). | Tests B1–B4 pass |
| **B2** | Agent and developer-machine CLI (section 4), local-only first, then `--push`. Supply-chain controls (4.5) in place **before** first publish. | Tests B5–B9 pass; owner reviews `docs/privacy-design.md` |
| **B3** | Known-leak check API and opt-in scanner button (section 3). **Do not start corpus collection until the owner confirms legal review.** Start with a corpus from user-reported and partner sources. | Tests B10–B14 pass |
| **B4** | Audit log with hash chain and evidence export (section 6). | Tests B15–B17 pass |
| **B5** | Canary spike (section 8). | Written go or no-go |
| **B6** | Control plane and gateway integration (section 7). | Gate in section 7 satisfied |

B1 is the cheapest and most credible slice. Build it right after the master's Phase 3.

---

## 11. Acceptance tests (fake values only)

**Caps and worst-case loss**
- **B1.** Three AI keys with caps verified $200 monthly, declared $50 daily, unknown → the Overview shows "$200 + $1,500 monthly ... + 1 key with no known cap" (declared daily caps normalise as 30 × daily). It never shows a plain dollar figure alone when a key is unbounded.
- **B2.** A `declared` cap not re-confirmed for 31 days decays to `unknown`.
- **B3.** Suggested cap appears only with at least 14 days of spend and matches the formula on a seeded history.
- **B4.** A spend alert's text contains the data-age caveat and never says "real-time".

**CLI**
- **B5.** Against a fixture home directory with an MCP config containing an inline `env` key, an `.env` tracked in git, and a world-readable shell profile with an exported key → all three found, with `tool`, `git_tracked` and `file_mode` set.
- **B6.** With network access blocked, `keyshift scan` succeeds and exits 0. With `--push`, the request body contains only the documented fields.
- **B7.** Search the CLI's stdout, stderr, log files and any temp files for the raw fixture keys → **not present**.
- **B8.** A key referenced indirectly (for example `${OPENAI_API_KEY}`) is not reported as an inline key.
- **B9.** `npm pack --dry-run` shows no unexpected files; the lockfile has integrity hashes; CI uses SHA-pinned actions.

**Leak check**
- **B10.** Seed the test corpus with the hash of fixture key K. Checking K returns "Found". Checking a different key returns "Not found" with the "does not mean safe" copy.
- **B11.** The request path is exactly `/api/leak/v1/range/` plus 5 hex characters; no query string, no body, no cookie, no extra headers carrying key material.
- **B12.** The scan page makes zero requests until the leak button is clicked.
- **B13.** The page's CSP allows exactly one `connect-src` origin.
- **B14.** Server logs from a test run contain no prefix-plus-IP pairs.

**Audit and export**
- **B15.** Modify one stored audit event → `verifyChain` reports the first broken link.
- **B16.** The application role cannot UPDATE or DELETE `audit_events`.
- **B17.** The export contains no raw secret values (search with the fixture keys) and includes the "Not an audit opinion" footer. It contains no "SOC 2 compliant" wording.

---

## 12. Copy rules for everything in this addendum

- Use: **found in a known-leak list**, **not found** (with the caveat), **verified cap**, **declared cap**, **unknown**, **worst-case loss**, **evidence**.
- Avoid: **safe**, **secure**, **protected**, **compliant**, **certified**, **real-time** (unless true and measured), **stolen**, **hacked**.
- Never state market size, customer counts, accuracy rates or growth figures that haven't been measured.
