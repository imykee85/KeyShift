# Launch posts (post from your own accounts)

## Hacker News: "Show HN"
**Title:** Show HN: Keyshift – find exposed AI API keys in your .env, entirely in the browser

**Text:**
I run an AI app with keys for six model providers spread over Vercel and Railway. When I tried to answer "which keys would I rotate if my host got breached", I couldn't list them.

Keyshift is a scanner for that. Paste a .env, JSON or code and it finds keys for 19 AI providers plus Stripe/AWS/GitHub/DB credentials, flags ones shipped to the browser (NEXT_PUBLIC_, VITE_...) or hardcoded, and scores exposure rather than counting keys.

Because people paste live secrets into it, the page is one HTML file with a CSP of `connect-src 'none'`. It cannot make a network request. No outside scripts, no fonts, no analytics. Source and the browser test that asserts zero requests: https://github.com/imykee85/keyshift

Next is the app: an inventory of fingerprints (never values), rotation schedules with per-host playbooks, and spend-spike alerts, with admin keys staying in your own CI.

I'd like feedback on the detection rules and on what you'd need before trusting a tool like this.

https://usekeyshift.dev

## X / Twitter (thread)
1/ I scanned my own AI startup's keys. Score: [YOUR SCORE]. [attach card]

2/ Most AI apps run 4-8 provider keys across Vercel, Railway, GitHub and laptops. One NEXT_PUBLIC_ in the wrong place and your OpenAI key is in every visitor's browser.

3/ So I built Keyshift: paste a .env, see which AI keys are exposed in 10 seconds.

4/ The page can't phone home. Its security policy blocks every network request. One file, open source, check it yourself.

5/ Free: usekeyshift.dev. The app (rotation reminders, spend spike alerts, incident mode) is next. Waitlist on the site.

## Reddit (r/SaaS, r/SideProject, r/nextjs, r/LocalLLaMA where allowed)
**Title:** I built a free scanner that shows which of your AI API keys are exposed. It runs fully in your browser.
Body: short version of the HN text, lead with the NEXT_PUBLIC_ problem, link the source first and the site second. Read each subreddit's self-promotion rule before posting.

## Indie Hackers
Title: "Building Keyshift in public: a key manager for AI apps that never holds your keys". Share the why-now (host breaches), the zero-custody rule, and the $99/month plan; ask readers how many AI keys they run.
