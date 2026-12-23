# Running Keyshift in production

Stack: Next.js 16 on Vercel, Clerk (sign-in, teams), Postgres (Supabase or Neon), Whop (billing), Resend (email), Slack webhooks.

## Settings in Vercel (Project → Settings → Environment Variables)

| Name | Kind | What |
|---|---|---|
| `DATABASE_URL` | Secret | Pooled Postgres connection string |
| `DIRECT_URL` | Secret | Direct (non-pooled) connection string; the build applies the schema with it (`db-push: applying` in the build log). Not needed when Vercel's Neon integration added `DATABASE_URL_UNPOOLED`: the build uses that. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Config | From Clerk → API keys |
| `CLERK_SECRET_KEY` | Secret | From Clerk → API keys |
| `KEYSHIFT_SECRET_KEY` | Secret | 32+ random characters; encrypts Slack webhooks. Never change it after launch (saved webhooks would stop opening) |
| `CRON_SECRET` | Secret | Any long random string; Vercel sends it to the daily job |
| `NEXT_PUBLIC_APP_URL` | Config | `https://usekeyshift.dev` |
| `WHOP_API_KEY` | Secret | Whop → Developer → API keys |
| `WHOP_WEBHOOK_SECRET` | Secret | The `ws_...` secret of the webhook below |
| `GITHUB_WEBHOOK_SECRET` | Secret | Turns on repo checks on every push (without it: once a day) |
| `KS_VERCEL_SLUG` | Config | The Vercel integration's URL slug: turns on "Connect Vercel" |
| `KS_VERCEL_CLIENT_ID` | Config | Its client id |
| `KS_VERCEL_CLIENT_SECRET` | Secret | Its client secret |
| `GITHUB_APP_CLIENT_ID` | Config | The GitHub App's client id: GitHub confirms who owns a connection |
| `GITHUB_APP_CLIENT_SECRET` | Secret | Its client secret |
| `WHOP_PLAN_STARTUP` | Config | The `plan_...` id of the $19/month plan |
| `WHOP_PLAN_GROWTH` | Config | The `plan_...` id of the $49/month plan |
| `ADMIN_EMAILS` | Config | Your email (comma-separated list); opens `/app/admin` (traction numbers) |
| `WHOP_COMPANY_ID` | Config | Your `biz_...` id |
| `RESEND_API_KEY` | Secret | For email alerts |
| `EMAIL_FROM` | Config | e.g. `Keyshift <alerts@usekeyshift.dev>` (a domain verified in Resend) |

## Whop
Product "Keyshift" with two plans: Startup $19 and Growth $49, both renew monthly. Webhook URL `https://usekeyshift.dev/api/webhooks/whop`, events `payment.succeeded`, `membership.activated`, `membership.updated`.
A payment carries `metadata.orgId`; renewals are matched by the saved membership id. A membership that becomes canceled, expired or completed returns the workspace to Free.

## Clerk
Turn on Organizations (membership optional) so customers can make a team workspace. Paths: sign-in `/sign-in`, sign-up `/sign-up`, after sign-up `/app/scan`. Production instance on `usekeyshift.dev` (Clerk shows the DNS records to add).

## Jobs
`/api/cron/daily` runs at 13:00 UTC (vercel.json): spike, exposure and rotation-due alerts (each sent once) and the Monday digest. On Vercel Pro change the schedule to hourly (`0 * * * *`); the digest then lands at 09:00 local time.

## Health
Signed in, open `/api/health`: database reachable and which settings are set (never their values).

## Customer spend runner
`public/runner.mjs`, fetched by the customer's GitHub Action. NOT VERIFIED against live provider docs: OpenAI `GET /v1/organization/costs` and Anthropic `GET /v1/organizations/cost_report` (Anthropic amounts read as cents). Before telling customers about it, run `node runner.mjs --dry-run` with your own admin keys and compare with the provider's billing page.

## Tests
`npm test` (set `TEST_DATABASE_URL` to a throwaway Postgres to include the database tests), `CHROMIUM=... npm run test:e2e` for the scanner privacy test. CI runs all of it plus a production build.

## Known-leak list
`/api/leak/v1/range/<5 hex>` answers from the `leak_corpus` table (hashes only) with random decoys, cacheable for 5 minutes. **Do not load any outside source into it until the owner confirms the legal review** (Addendum B 3.5). Today it only fills from customers who opt in to add the hash of a key they declared exposed.

## Audit log
`scripts/db-extra.sql` installs a trigger that blocks UPDATE and DELETE on `audit_events`; the build runs it after every schema push (`db-push: audit trigger applied` in the build log).

## CLI
`packages/cli`. Publish by pushing a tag `cli-v<version>` matching `packages/cli/package.json`; `.github/workflows/release-cli.yml` publishes with npm provenance. It needs a GitHub environment named `npm` with the secret `NPM_TOKEN` (an npm automation token from an account with 2FA).
