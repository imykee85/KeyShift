# Owner to-do (what FVU answers with)

1. Create an empty GitHub repo `imykee85/keyshift` (github.com/new, no README). Make it **Public** at launch (the open source is the trust signal). Then tell Claude, who pushes everything.
2. Look at what is on keyshift.com and keyshift.io (USPTO search was clear on 2026-10-22: no live or dead "Keyshift" marks).
3. Cloudflare account (free) → Workers & Pages → Create → Pages → connect the GitHub repo. Build command: none. Output directory: `public`.
4. In that Pages project: Settings → Bindings → add KV namespace named `WAITLIST` (create one called keyshift-waitlist).
5. Custom domains → add `usekeyshift.com` and `www.usekeyshift.com`; copy the DNS records it shows into GoDaddy (or move the domain's nameservers to Cloudflare, simplest).
6. Email: make `privacy@`, `security@` and `hello@usekeyshift.com` reach you (Cloudflare Email Routing is free).
7. Open https://usekeyshift.com on your phone and laptop, scan the sample, join the waitlist once to test.
8. Dogfood: scan Eclipse's own `.env` values from Vercel, screenshot the card.
9. Post the launch (texts in `docs/launch-posts.md`) from your own X, Hacker News, Reddit and Indie Hackers accounts; reply to comments the first day.
10. Read the waitlist emails and offer the first ten a 30-minute call.
11. For the app (Phase 1+): create Supabase and Stripe accounts when you want the app built.
