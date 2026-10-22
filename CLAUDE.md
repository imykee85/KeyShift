# Keyshift: notes for Claude

Read `docs/master-brief.md` before changing anything. Rule zero: no raw secret value is ever written to disk, a database, a log, analytics, an error report or a URL.

## Owner rules (Mike)
- **FVU** ("full vision update"/progress): answer ONLY with the list of things the OWNER still has to do. Everything that does not need him must already be done before answering. Keep `docs/owner-todo.md` current and answer from it; remove items the moment he reports them done.
- He works from the Claude app with no laptop: dashboard steps are explained click by click.
- Domain: usekeyshift.com (owned). Host: Cloudflare Pages (static `public/`, waitlist in `functions/api/waitlist.js`, KV binding `WAITLIST`).

## Checks before every push
`npm test` and `CHROMIUM=... npm run test:e2e` must pass. The scanner page stays one file with zero outside resources. After any wording change on the share card, run `npm run og`.

## Status
- Phase 0 (scanner) and 0.5 (domain, waitlist) built 2026-10-22. Next: Phase 1 app (Next.js + Supabase), which needs the owner's Supabase account.
- Facts on the page: 19 AI providers + 5 other secret kinds. Rotation, spend alerts and the app are marked "Coming". Do not claim them as live.
