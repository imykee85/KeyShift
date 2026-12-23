# keyshift CLI

Find AI provider keys on your machine: project `.env` files, agent and MCP configs (Claude, Cursor, VS Code, Windsurf, Zed, Codex, Gemini CLI), shell profiles and tool credential files.

```
npx https://usekeyshift.dev/keyshift.tgz scan            # this folder plus known config locations in your home directory
npx https://usekeyshift.dev/keyshift.tgz scan --no-home  # this folder only
npx https://usekeyshift.dev/keyshift.tgz scan --json
```

- **No network.** Without `--push` it makes no network call at all.
- **No values.** It prints the provider, variable, `prefix…last4`, file and line. Never a key.
- **Flags:** inline keys in agent configs, world-readable files, files tracked in git, `.env` files not in `.gitignore`, public prefixes.
- **Zero dependencies**, one file you can read: [`keyshift.mjs`](keyshift.mjs).

## For coding agents

`keyshift mcp` lets Claude Code, Cursor or any MCP client scan the project without seeing a key. Make a token in KeyShift (Settings, Agents) to add your workspace:

```
claude mcp add keyshift --env KEYSHIFT_TOKEN=ksm_... -- npx -y https://usekeyshift.dev/keyshift-2.tgz mcp
```

`--push` sends fingerprints and metadata to your Keyshift workspace, with `KEYSHIFT_TOKEN`. Exactly what it sends: [privacy design](../../docs/privacy-design.md).

Config locations change between tool versions; the list in `homeCandidates()` is best effort.
