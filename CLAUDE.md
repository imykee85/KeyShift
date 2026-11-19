# Keyshift: notes for Claude

Read `docs/master-brief.md`, then `docs/addendum-a-incidents.md` (wins over the master on incidents) and `docs/addendum-b-moat.md`, before changing anything. Rule zero: no raw secret value is ever written to disk, a database, a log, analytics, an error report or a URL.

## Owner rules (Mike)
- **FVU** ("full vision update"/progress): answer ONLY with the list of things the OWNER still has to do. Everything that does not need him must already be done before answering. Keep `docs/owner-todo.md` current and answer from it; remove items the moment he reports them done.
- **Preview link (owner 2026-10-22):** after EVERY change, end the report with the one stable link to the live site. Every push goes to `main`, so the site is always the Production deployment: its permanent address https://key-shift-ai-labs8.vercel.app (Vercel project `key-shift`, team `ai-labs8`; derived from the deployment link the owner sent, not yet confirmed to open), and https://usekeyshift.dev once the domain is connected. Never give per-deployment hash links.
- He works from the Claude app with no laptop: dashboard steps are explained click by click.
- Domain: usekeyshift.dev (owned). Host: Vercel. Stack and settings: `docs/ops.md`.

## Checks before every push
`npx tsc --noEmit`, `npm test` with `TEST_DATABASE_URL` set to a throwaway Postgres, `npx next build`, `CHROMIUM=... npm run test:e2e`. The scanner page (`public/scanner.html`, served at `/`) stays one file with zero outside resources; its rules are mirrored in `src/lib/core/detect.ts` and a test keeps them equal. After wording changes on the share card, run `npm run og`.

## Architecture
- `public/scanner.html`: the free public scanner (strict CSP header in `next.config.mjs`).
- `src/lib/core/`: pure logic (detect, risk, spike, playbook, messages), used in the browser and on the server.
- `src/lib/inventory.ts`: keys, locations, spend, rotations. Every browser field passes `cleanText`, which refuses anything that looks like a live secret.
- Workspace = Clerk organization id or the user id (`src/lib/session.ts`). Admin = personal workspace or `org:admin`.
- Plans: free (5 keys, email reminders) and startup ($29, Whop). `requirePaid` gates spend, Slack, incident rotations, the runner.
- `src/lib/alerts.ts`: daily job, alerts deduplicated by a unique key, Monday digest (includes open incidents).
- Addendum A: `src/lib/core/incident.ts` (blastRadius, evidenceFor, rank, status text), `src/lib/incidents.ts` (declare, checklist actions, close), screens `/app/incident`, `/app/incident/[id]`, `/app/keys/radius`. Key locations carry `context` and `runtimeRef` (the Scan screen's "Runtime" field). Rotations are the source of truth for evidence: a rotation without a new fingerprint still means the value changed.
- Addendum B: caps (`src/lib/core/caps.ts`, states verified/declared/unknown/none, decay, worst-case loss, suggested cap), audit log (`src/lib/audit.ts`, hash chain, trigger in `scripts/db-extra.sql`), evidence export (`src/lib/evidence.ts`, tiny PDF writer `src/lib/pdf.ts`), known-leak list (`src/lib/leak.ts`, `/api/leak/v1/range/<5hex>`, public scanner's opt-in button), CLI (`packages/cli/keyshift.mjs`, zero deps, detection copied verbatim from the scanner; a test enforces it), traction page `/app/admin`.
- Plans: free, startup ($29), growth ($99: audit log + evidence export). Prices set by the owner 2026-10-22: $0 / $29 / $99 (the briefs' $99/$299 are superseded). `requireGrowth` gates those.
- The scanner page may contact exactly one origin (https://usekeyshift.dev) in exactly two opt-in places (leak button, scan counter). CI enforces it.

## Design (owner 2026-10-22, from reference screenshots of a security product's site; adapt, never copy its brand, copy or logos)
Light and dark (owner 2026-10-22): a sun/moon button in the homepage nav and the app sidebar/top bar stores only "light" or "dark" in `localStorage["ks-theme"]` (applied before paint), else the device setting; every colour is a token redefined for dark. Light: canvas #F5F5F4 with an 18px dot grid, white cards with soft shadows, near-black glossy primary buttons (#3A3A3A to #141414), light grey secondary buttons, a white pill on the active nav item, tilted floating dashboard cards in the hero, "tag" pills over centred section headings, system SF/Segoe font (no web fonts on the scanner page). Homepage (2026-10-22 redesign): sticky glass nav with a phone menu, hero chip to Incident mode, sections Problem, Incidents, Gap, Scanner, CLI, Proof, Pricing, dark CTA card, 4-column footer; on phones the hero and everything below it is centred, the top bar has no Get started (it is in the ☰ menu), the hosts strip scrolls on its own, and portrait phones are locked to a 75% view (layout width = screen / 0.75, scale pinned; owner chose this look from a screenshot). The public page must NOT explain how privacy is built (no hashing method, fingerprint format, CSP, k-anonymity, source link): competitors could copy it (owner 2026-10-22); the 'Don't trust us' section was removed. `/api/health` is public and also says whether the two Clerk keys come from the same Clerk app. Shield-and-key logo, the name is written "KeyShift" everywhere people see it (owner 2026-10-22; the npm command and package stay `keyshift`). No customer logos or invented user counts: the strip lists the hosts we support, and stats are product facts.

## Status
- Full app built 2026-10-22: scan (public and in-app), inventory, risk, playbooks, spend (manual, CSV, runner), spike alerts, Slack and email, Monday digest, incident mode, teams, Whop billing, terms and privacy. Tested locally (unit, real Postgres, browser). NOT tested live: Clerk, Whop, Resend, Slack, the runner's provider endpoints.
- 2026-10-22: both addenda built (A: 5a–5c, 0.6; B: B0 sweep, B1, B2 CLI unpublished, B3 without outside corpus, B4). A4 is built as "exposed" (safer); owner asked.
- Not built: host connectors and GitHub App (need app registrations), customer-side auto-rotation, SSO, curated incident feed (needs an editorial process), leak-corpus collection (legal gate), canary (owner's research), gateway/control plane (gate: 10 customers asking + owner approval).
