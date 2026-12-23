# KeyShift

**Know every AI key you run before someone else does.** → [usekeyshift.dev](https://usekeyshift.dev)

Paste a `.env`, a config file or code. KeyShift finds keys for 19 AI providers (OpenAI, Anthropic, Gemini, OpenRouter, Groq, fal, xAI, Replicate, Hugging Face, Perplexity, Together, Fireworks, ElevenLabs, DeepSeek, Mistral, Cohere, Higgsfield, Runway, Stability) plus Stripe, AWS, GitHub, Supabase service-role and database credentials. It shows which keys reach the browser, which are hardcoded, and scores the exposure.

## Verify the privacy claim yourself

The whole scanner is one file: [`public/index.html`](public/index.html).

1. Line 3 is its Content-Security-Policy: `default-src 'none'; connect-src 'none'; form-action 'none'`. The browser refuses every network request the page might try. The host sends the same policy as a header ([`public/_headers`](public/_headers)).
2. It loads no outside scripts, fonts, images or analytics. CI fails if `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or an outside script appears in it.
3. A raw value is hashed with SHA-256 in the browser and dropped. Only provider, fingerprint, format prefix, last 4 characters, variable name and line are kept, in memory, for the open tab. Nothing goes to `localStorage`.
4. The browser test ([`tests/e2e.mjs`](tests/e2e.mjs)) scans a test key and asserts zero network requests and that the key is not in the DOM, the textarea, storage or the console.

## How detection works

- Every pattern runs over the whole text, so keys in JSON and in the middle of code are found, not only `KEY=value` lines.
- Overlaps resolve first match wins; providers without a fixed format (fal, Higgsfield, ElevenLabs...) are found by variable name.
- `export`, `const`, `let`, `var` are stripped before reading names. `NEXT_PUBLIC_`, `VITE_`, `EXPO_PUBLIC_`, `REACT_APP_`, `NUXT_PUBLIC_`, `PUBLIC_`, `GATSBY_` mean "shipped to the browser".
- Placeholders (`your_api_key`, `sk-xxxxxx`, `<key>`, `...`) are ignored.
- **Score is exposure, not inventory.** A clean server-side `.env` with twelve keys scores 0. Public prefix +40, hardcoded +30, both 50; overall = worst key + a quarter of the rest. Healthy < 30 ≤ Elevated < 60 ≤ Critical.

## The app

Free: 3 keys per scan, up to 3 tracked keys, rotation reminders. Startup ($19/month): unlimited keys, spend tracking with spike alerts, cap states and worst-case loss, incident mode for hosts, packages, images, CI workflows, tools and vendors (blast radius, evidence, priority), a blast-radius map, a Monday digest and a spend runner that runs in your own CI. Growth ($49/month): a tamper-evident audit log and evidence export.

## CLI

`npx https://usekeyshift.dev/keyshift.tgz scan` finds keys in env files, agent and MCP configs and shell profiles on your machine, with no network call. See [`packages/cli`](packages/cli) and [`docs/privacy-design.md`](docs/privacy-design.md).

The app stores only fingerprints, prefixes, last 4 characters, variable names and locations. The server also refuses any field that looks like a live key.

## Run it

```
npm install
npm test                                  # add TEST_DATABASE_URL for the database tests
npx next dev                              # needs DATABASE_URL; set KEYSHIFT_DEV_USER=user_dev to skip sign-in locally
CHROMIUM=/path/to/chrome npm run test:e2e # scanner privacy test
```

Production setup: [`docs/ops.md`](docs/ops.md).

MIT licensed.
