# KeyShift: whole-app overview

Last updated 2026-10-22. What the app does, how it is built, what is tested, and what is still open.

## What it is
KeyShift finds the AI provider keys (OpenAI, Anthropic, Gemini and others) in your env files, configs, hosts and agent setups. It flags keys that reach the browser, keeps them on a rotation schedule, watches daily spend for spikes, and tells you what to rotate first when an upstream source is compromised. It never stores a usable key: only a one-way fingerprint, the provider, the variable name and the last 4 characters.

## Plans
| Plan | Price | Includes |
|---|---|---|
| Free | $0 | Scanner, up to 5 tracked keys, rotation reminders by email |
| Startup | $29 / month | Unlimited keys and hosts, spend alerts in Slack, incident mode, spend runner, Monday digest, team workspaces |
| Growth | $99 / month | Everything in Startup, tamper-evident audit log, evidence export (PDF and CSV) |

Payments run through Whop. Plan gates: `requirePaid` (spend, Slack, incident rotations, runner) and `requireGrowth` (audit log, evidence export).

## Public pages
- **`/`**: the homepage and free scanner (`public/scanner.html`, one static file, no outside resources). Sections: hero, hosts strip, problem, incident mode, where it fits, scanner, CLI, pricing, CTA, footer. Light and dark with a sun/moon button (`localStorage "ks-theme"`). Portrait phones use a fixed 75% layout.
- **`/privacy`**, **`/terms`**: legal pages.
- **`/api/health`**: owner self-check. Says whether the database answers, whether the two Clerk keys come from the same Clerk app, and which settings are present (never their values).
- **`/sign-in`**, **`/sign-up`**: Clerk.

## App screens (signed in, under `/app`)
- **Overview** (`/app`): worst-case loss, incident banner, key summary.
- **Scan** (`/app/scan`): scan pasted or dropped files in the browser; results go into the inventory as fingerprints.
- **Keys** (`/app/keys`, `/app/keys/[id]`): inventory with locations, caps (verified, declared, unknown, none), rotations and playbooks.
- **Blast radius** (`/app/keys/radius`): which keys sit in which runtime.
- **Spend** (`/app/spend`): daily spend chart, spike alerts, manual entry and CSV import.
- **Incident** (`/app/incident`, `/app/incident/[id]`): declare a compromised host, package, image, CI workflow, tool or vendor; blast radius, evidence states, priority order, checklist, status text, close.
- **Settings** (`/app/settings`): plan, billing, Slack webhook (encrypted), email, leak check toggle, audit log (Growth), evidence export (Growth), team.
- **Admin** (`/app/admin`): traction numbers, for addresses in `ADMIN_EMAILS` only.

## API routes (all require sign-in unless noted)
Keys and locations (`/api/keys`, `/api/keys/[id]`, `/api/keys/[id]/locations/[locId]`), rotations, spend, incidents (`/api/incidents`, `/api/incidents/[id]`), components, radius, alerts, audit, export, settings (incl. token and Slack test), me, metrics.
Public or self-authenticating:
- `/api/webhooks/whop`: Whop signature (`ws_` secret, verified with `@whop/sdk`).
- `/api/ingest/keys`, `/api/ingest/spend`: CLI and runner, with the settings token.
- `/api/cron/daily`: daily job, `CRON_SECRET`.
- `/api/leak/v1/range/[prefix]`: known-leak check, 5 hex characters only.
- `/api/metrics/scan`: opt-in scan counter, sends the number 1.

## How it is built
- Next.js 16 (App Router), React 19, TypeScript.
- Postgres via Prisma 5; the schema is applied by the Vercel build (`scripts/db-push.mjs`), plus `scripts/db-extra.sql` for the audit trigger.
- Clerk for sign-in; a workspace is a Clerk organization or the user (`src/lib/session.ts`).
- Email with Resend; Slack via incoming webhooks (only `hooks.slack.com`).
- Detection rules live in three places and a test keeps them identical: the scanner script, `src/lib/core/detect.ts`, and `packages/cli/keyshift.mjs`.
- Pure logic in `src/lib/core/` (detect, risk, spike, playbook, messages, incident, caps), shared by browser and server.
- Audit log is hash-chained and append-only; evidence export uses a small PDF writer (`src/lib/pdf.ts`).
- CLI (`packages/cli`): zero dependencies, published only through a provenance workflow (not yet published).
- Security: strict headers in `next.config.mjs`; the scanner page's policy allows exactly one outside origin, used only on an explicit click or tick (CI checks this).

## Tests
- `npm test`: 66 unit and integration tests, run against a throwaway Postgres (`TEST_DATABASE_URL`). Pass.
- `tests/e2e.mjs`: browser checks of the public page at desktop and phone width (no network calls, no key left in the DOM, no sideways scroll). 27 checks. Pass.
- CI (`.github/workflows/ci.yml`): type check, tests, build, browser checks, scanner network rule. Latest runs on `main` pass.

## Live status
- **Working on the live site (confirmed by the owner):** homepage, theme toggle, phone layout, sign-in with GitHub and Google.
- **Not yet confirmed on the live site:** the signed-in screens (scan, keys, spend, incidents, settings), payments, email, Slack, the daily job.
- **Not configured yet:** Whop keys and plan ids, Resend (email), `ADMIN_EMAILS`, `NEXT_PUBLIC_APP_URL`. Until these are set, payments and email do not work.
- **Domain:** usekeyshift.com is not yet connected to Vercel. The working address is https://key-shift-ai-labs8.vercel.app.

## Not built (by design or later)
Host connectors and a GitHub App (need app registrations), automatic rotation on the customer side, SSO, a curated incident feed (needs an editorial process), collection of leaked-key hashes from outside sources (waits for legal review), canary testing (owner research), gateway or control plane (gate: 10 customers asking and owner approval).

## Open decisions and owner to-do
See `docs/owner-todo.md`. Highlights: connect the domain, add Whop and Resend settings, run the live test list, approve the A4 rule, legal review, CLI publish approval.
