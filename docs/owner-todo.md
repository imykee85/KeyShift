# Owner to-do (what FVU answers with)

1. Create an empty GitHub repo `imykee85/keyshift` (github.com/new, no README). Make it **Public** at launch (the open source is the trust signal). Then tell Claude, who pushes everything.
2. Cloudflare account (free) → Workers & Pages → Create → Pages → connect the GitHub repo. Build command: none. Output directory: `public`.
3. In that Pages project: Settings → Bindings → add KV namespace named `WAITLIST` (create one called keyshift-waitlist).
4. Custom domains → add `usekeyshift.com` and `www.usekeyshift.com`; copy the DNS records it shows into GoDaddy (or move the domain's nameservers to Cloudflare, simplest).
5. Email: make `privacy@`, `security@` and `hello@usekeyshift.com` reach you (Cloudflare Email Routing is free).
6. Open https://usekeyshift.com on your phone and laptop, scan the sample, join the waitlist once to test.
7. Dogfood: scan Eclipse's own `.env` values from Vercel, screenshot the card.
8. Post the launch (texts in `docs/launch-posts.md`) from your own X, Hacker News, Reddit and Indie Hackers accounts; reply to comments the first day.
9. Read the waitlist emails and offer the first ten a 30-minute call.
10. For the app (Phase 1+): create Supabase and Stripe accounts when you want the app built.

Name checks done 2026-10-22: no USPTO marks; keyshift.com/.ai etc. are unrelated businesses (business growth, social good), keyshift.io is parked at Namecheap.
