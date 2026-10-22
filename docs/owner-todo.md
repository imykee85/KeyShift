# Owner to-do (what FVU answers with)

1. Create accounts (free tiers are fine): Vercel, Clerk, Supabase (or Neon) for Postgres, Resend. Whop you already have.
2. Vercel: Add New → Project → import `imykee85/keyshift`. Framework Next.js, defaults. Before the first deploy, add every setting in `docs/ops.md` (Claude walks you through each).
3. Supabase: new project → Connect → copy the pooled string to `DATABASE_URL` and the direct string to `DIRECT_URL`.
4. Clerk: new application "Keyshift" (email + Google), turn on Organizations (membership optional), copy the two keys. Later: production instance on usekeyshift.com and its DNS records in GoDaddy.
5. Whop: product "Keyshift", plan Startup $99/month; webhook to https://usekeyshift.com/api/webhooks/whop with payment.succeeded, membership.activated, membership.updated; copy API key, webhook secret, plan id, company id.
6. Resend: add domain usekeyshift.com, add its DNS records in GoDaddy, make an API key.
7. Vercel → Domains: add usekeyshift.com and www; copy the records into GoDaddy.
8. Email: make privacy@, security@ and hello@usekeyshift.com reach you (Cloudflare Email Routing or Google Workspace).
9. Live test on phone and laptop: sign up, scan, add keys, rotate one, upgrade with a real card, cancel, check /api/health.
10. Run the spend runner once with `--dry-run` with your own OpenAI/Anthropic admin keys and compare with the providers' billing pages.
11. Make the GitHub repo Public on launch day (Settings → General → Danger Zone).
12. Scan Eclipse's keys and screenshot the card; post the launch posts from your own accounts; answer comments on day one.
13. Offer the first ten paying teams a 30-minute call.
