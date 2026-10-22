# Keyshift: notes for Claude

Read `docs/master-brief.md` before changing anything. Rule zero: no raw secret value is ever written to disk, a database, a log, analytics, an error report or a URL.

## Owner rules (Mike)
- **FVU** ("full vision update"/progress): answer ONLY with the list of things the OWNER still has to do. Everything that does not need him must already be done before answering. Keep `docs/owner-todo.md` current and answer from it; remove items the moment he reports them done.
- He works from the Claude app with no laptop: dashboard steps are explained click by click.
- Domain: usekeyshift.com (owned). Host: Vercel. Stack and settings: `docs/ops.md`.

## Checks before every push
`npx tsc --noEmit`, `npm test` with `TEST_DATABASE_URL` set to a throwaway Postgres, `npx next build`, `CHROMIUM=... npm run test:e2e`. The scanner page (`public/scanner.html`, served at `/`) stays one file with zero outside resources; its rules are mirrored in `src/lib/core/detect.ts` and a test keeps them equal. After wording changes on the share card, run `npm run og`.

## Architecture
- `public/scanner.html`: the free public scanner (strict CSP header in `next.config.mjs`).
- `src/lib/core/`: pure logic (detect, risk, spike, playbook, messages), used in the browser and on the server.
- `src/lib/inventory.ts`: keys, locations, spend, rotations. Every browser field passes `cleanText`, which refuses anything that looks like a live secret.
- Workspace = Clerk organization id or the user id (`src/lib/session.ts`). Admin = personal workspace or `org:admin`.
- Plans: free (5 keys, email reminders) and startup ($99, Whop). `requirePaid` gates spend, Slack, incident rotations, the runner.
- `src/lib/alerts.ts`: daily job, alerts deduplicated by a unique key, Monday digest.

## Status
- Full app built 2026-10-22: scan (public and in-app), inventory, risk, playbooks, spend (manual, CSV, runner), spike alerts, Slack and email, Monday digest, incident mode, teams, Whop billing, terms and privacy. Tested locally (unit, real Postgres, browser). NOT tested live: Clerk, Whop, Resend, Slack, the runner's provider endpoints.
- Not built (Growth plan, later): host connectors (Vercel/Railway names), GitHub App, customer-side auto-rotation, SSO, audit log.
