# Owner to-do (what FVU answers with)

## To go live
1. Accounts: Vercel and Neon you have; create Clerk and Resend. Whop you already have.
2. Vercel: Add New → Project → import `imykee85/KeyShift`. Before the first deploy, add every setting in `docs/ops.md` (Claude walks you through each).
3. ~~Database~~ done 2026-10-22 (Neon project keyshift, DATABASE_URL and DIRECT_URL in Vercel). Old note: in the Vercel project, Storage → Create Database → Neon → name it keyshift → Connect, ticking Production and Preview. It fills the settings in for you.
4. ~~Clerk~~ done 2026-10-22 (development keys in Vercel; Organizations on, membership optional). Old note: new application "Keyshift" (email + Google), turn on Organizations (membership optional), copy the two keys. Later: production instance on usekeyshift.com and its DNS records in GoDaddy.
5. Whop: product "Keyshift" with two monthly plans, Startup $99 and Growth $299; webhook to https://usekeyshift.com/api/webhooks/whop with payment.succeeded, membership.activated, membership.updated; copy API key, webhook secret, both plan ids and the company id.
6. Resend: add domain usekeyshift.com, add its DNS records in GoDaddy, make an API key.
7. Vercel → Domains: add usekeyshift.com and www; copy the records into GoDaddy.
8. Email: make privacy@, security@ and hello@usekeyshift.com reach you (Cloudflare Email Routing or Google Workspace).
9. Set `ADMIN_EMAILS` (Config) to your email so /app/admin shows the traction numbers.
10. Live test on phone and laptop: sign up, scan, add keys, rotate one, declare a test incident, upgrade with a real card, export evidence on Growth, cancel.
11. Run the spend runner once with `--dry-run` with your own OpenAI/Anthropic admin keys and compare with the providers' billing pages.

## Before the first payment
- Upgrade the Vercel team to Pro (Hobby is for non-commercial use only).

## Decisions only you can make
12. **Addendum A test A4 conflicts with its own rules.** A4 says a key rotated 10 days *before* the incident window is "rotated before, not affected". But that key's current value was the one live during the window, so by the addendum's own definition it is "exposed". I built it as **exposed** (safer). Tell me if you want A4 as written.
13. **Legal review before collecting leaked-key hashes** (Addendum B 3.5): terms of service of each source, computer-misuse and data-protection law. Until you confirm, the known-leak list only fills from customers who opt in. No outside collection is built.
14. **Read `docs/competitors.md`** (checked 2026-10-22, mostly secondary sources) and confirm the wedge still holds before pitching (Addendum B gate B0).
15. **Read `docs/privacy-design.md`** and approve it before the CLI is published (gate B2).

## CLI publishing
16. npm account with 2FA; create an npm automation token; in GitHub → Settings → Environments, make an environment `npm` with the secret `NPM_TOKEN`. Then tell me and I'll push the tag `cli-v0.1.0` (the workflow publishes with provenance).

## Research only you can run
17. Canary spike (Addendum B 8, two days max): with your own OpenAI/Anthropic accounts and within their terms, make a deliberately limited key and see whether the provider's dashboard or logs show blocked or failed requests. Tell me what you see; I'll write `docs/canary-findings.md` with a go or no-go.

## Launch
18. Make the GitHub repo Public on launch day (Settings → General → Danger Zone).
19. Scan Eclipse's keys and screenshot the card; post the launch posts from your own accounts; answer comments on day one.
20. Offer the first ten paying teams a 30-minute call.
