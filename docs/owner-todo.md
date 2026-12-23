# Owner to-do (what FVU answers with)

Updated 2026-12-23. Remove an item the moment it is done.

## Launch checklist, in order

**A. Domain and sign-in (blocks everything else)**
1. ~~Domain~~ done: `usekeyshift.dev` was bought in Vercel, so its DNS lives in Vercel (Domains → usekeyshift.dev → DNS Records). Check it is attached to the KeyShift project (Settings → Domains shows it as Valid).
2. Clerk: create the **production** instance for usekeyshift.dev (Clerk shows its DNS records). Turn on Organizations (membership optional). Copy the new publishable and secret keys into Vercel for Production only (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` Config, `CLERK_SECRET_KEY` Secret). Then open `/api/health` on usekeyshift.dev and check the Clerk line says "ok".
3. Sign up with a new account on usekeyshift.dev and sign in with Google and GitHub.

**B. Hosting**
4. Vercel → Settings → Plan: upgrade the team to Pro. Hobby is for non-commercial use only. Do this before step 8.

**C. Payments (Whop)**
5. Create the Whop API key for the KeyShift business → `WHOP_API_KEY` (Secret).
6. Register the webhook `https://www.usekeyshift.dev/api/webhooks/whop` (with www: the bare address redirects). Events: `payment.succeeded`, `membership.activated`, `membership.updated`, `refund.created`, `refund.updated`. Copy its `ws_` secret → `WHOP_WEBHOOK_SECRET` (Secret).
7. Set `WHOP_PLAN_STARTUP` = `plan_NJ58K0OssXeKL` (Config), `WHOP_PLAN_GROWTH` = `plan_6Jl9qe6XLTmix` (Config), `WHOP_COMPANY_ID` = your `biz_...` id (Config). Confirm the plan prices in Whop are $19 and $49.
8. Test: one real purchase on Startup with your own card, then a cancel. Check the plan turns on and off in the app.

**D. Email (Resend)**
9. Resend: add `usekeyshift.dev`, add its DNS records in Vercel (Domains → usekeyshift.dev → DNS Records), wait for verified.
10. Create the API key → `RESEND_API_KEY` (Secret). Set `EMAIL_FROM` = `KeyShift <alerts@usekeyshift.dev>` (Config).
11. Make `hello@`, `privacy@` and `security@usekeyshift.dev` reach you (Cloudflare Email Routing or Google Workspace).

**E0. Repo checks on every push (webhook) — kept for later (owner 2026-12-23)**
- Vercel: add `GITHUB_WEBHOOK_SECRET` (Secret), any 30 or more random letters and numbers; keep a copy.
- GitHub → Settings → Developer settings → GitHub Apps → KeyShift: Webhook Active, URL `https://www.usekeyshift.dev/api/webhooks/github`, the same secret, event **Push**. Until then repos are checked once a day.
- Same page: the callback URL list must include `https://usekeyshift.dev/api/github/callback` (needed when someone connects GitHub).

**E2. Safety before launch (checked 2026-12-23)**
- Support mail: nothing receives mail for hello@ or privacy@usekeyshift.dev (no MX record), and the site shows both addresses.
- Database backups: Neon keeps 6 hours of history and there is no daily snapshot.
- Spam and flood protection: no Vercel Firewall rate limit yet.

**E1. Vercel connection** (Vercel → team → Integrations → Integrations Console → Create)
- Redirect URL `https://usekeyshift.dev/api/vercel/callback`; API scopes: Projects **Read**, Global Project Environment Variables **Read**, everything else None.
- Then in Vercel env vars: `KS_VERCEL_SLUG` (Config), `KS_VERCEL_CLIENT_ID` (Config), `KS_VERCEL_CLIENT_SECRET` (Secret).

**E. Settings**
12. `NEXT_PUBLIC_APP_URL` = `https://usekeyshift.dev` (Config).
13. `ADMIN_EMAILS` = your email (Config). Opens `/app/admin`.
14. Check `/api/health` shows every setting as "set" (except optional ones).

**F. Full test on the live site (one pass, then tell Claude what breaks)**
15. Scan: paste a sample `.env`, scan, add the keys.
16. Keys: rotate one key (mark rotated), set a policy, check the history.
17. Spend: add one row by hand, add a CSV, check the spike chart.
18. Incident: declare a test incident on a Startup account, work the checklist, close it.
19. Growth (after step 8): export evidence as PDF and CSV, check the audit log.
20. Settings: turn Slack on with a test webhook, check the test message arrives.
21. Phone: repeat 15 to 16 on a real iPhone and Android phone.

**G. Before public launch**
22. Decide the A4 rule (below).
23. Lawyer review of Terms and Privacy (they were written from the app, not reviewed).
24. Make the GitHub repo public only when you are ready (Settings → General → Danger Zone). The public scanner is already public.

## Decisions only you can make
- **A4 rule.** A key rotated 10 days before an incident window is marked "rotated before" by its own test wording, but its live value was in use during the window. Built as **exposed** (safer). Confirm or change it.
- **Leaked-key list.** No collection from outside sources until legal review (Addendum B 3.5). Only opt-in customer contributions for now.
- **Competitors.** Read `docs/competitors.md` (mostly secondary sources) and confirm the wedge before pitching.
- **Privacy design.** Read `docs/privacy-design.md` and approve it before the CLI is published.

## CLI publishing
- npm account with 2FA. Create an automation token. In GitHub → Settings → Environments, make an environment `npm` with the secret `NPM_TOKEN`. Then tell Claude, and it pushes the tag `cli-v0.1.0` (the workflow publishes with provenance).

## Research only you can run
- Canary spike (Addendum B 8, two days at most): with your own OpenAI or Anthropic accounts and within their terms, make a limited key and see what the provider's dashboard or logs show. Send Claude what you see; it writes `docs/canary-findings.md` with a go or no-go.

## After launch
- Scan Eclipse's keys and screenshot the result for the launch post.
- Post the launch posts from your own accounts and answer comments on day one.
- Offer the first ten paying teams a 30-minute call.
