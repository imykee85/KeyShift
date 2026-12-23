# Keyshift privacy design (one page)

Keyshift's rule: no usable key value is ever stored, logged, sent or put in a URL by Keyshift.

## The public scanner (usekeyshift.dev)
- One HTML file. No outside scripts, fonts, images or analytics.
- Scanning happens in your tab. Each value is hashed (SHA-256) and the value is dropped; the page keeps provider, fingerprint, format prefix, last 4 characters, variable name and line.
- Its Content-Security-Policy allows network connections to exactly one origin, `https://usekeyshift.dev`, and the page uses it in two places only, both opt-in:
  - **Check against known leaks** (button): one `GET /api/leak/v1/range/<5 hex characters>` per unique key. No body, no query string, no cookies. The server answers every stored hash suffix for that prefix plus random decoys; the comparison happens in your tab. A request reveals 5 hex characters of a hash, shared by roughly 1 in a million possible hashes.
  - **Help us count scans** (checkbox, off by default): `POST /api/metrics/scan` with the body `1`.

## The app
Per key it stores provider, fingerprint, format prefix, last 4, variable name, where it lives (host, project, runtime), owner, policy, rotation dates, cap state, playbook progress and daily dollar amounts. The server refuses any submitted field that looks like a live key.

## The CLI (`npx https://usekeyshift.dev/keyshift.tgz scan`)
- **Reads:** project files named `.env*`, compose files, `.github/workflows/*.yml`, agent and MCP configs in the project (`.mcp.json`, `.cursor/`, `.vscode/`, `.claude/`, `.gemini/`, `.codex/`), and in your home directory: known AI-tool configs (Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Zed, Codex, Gemini CLI), shell profiles (`.zshrc`, `.bashrc`, `.bash_profile`, `.profile`, `.zprofile`, fish) and `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`. It runs `git` locally to see whether a file is tracked or ignored. Files over 2 MB are skipped.
- **Prints:** provider, variable, `prefix…last4`, file, line, tool and flags. Never a value. Nothing is written to disk.
- **Network:** none, unless you pass `--push`.
- **`--push` sends**, per finding and nothing else: `provider, fingerprint, prefix, last4, host ("local"), ref (file path, with your home shown as ~), varName, exposure, context ("local_dev"), runtimeRef, tool, agentReadable, fileMode, gitTracked`, with your workspace token. A test checks the exact field list.

- **`keyshift mcp`** (for coding agents) runs the same scan on request and gives the agent variable names, files, lines, last 4 and flags. With `KEYSHIFT_TOKEN` it also calls `/api/mcp` for the workspace tools; tracking a scan sends the same fields as `--push`. When a rotation is recorded with a file, the new key is hashed locally and only its fingerprint, prefix and last 4 are sent.

## Known-leak list
Holds hashes only (`hash_prefix`, `hash_suffix`, first seen, source class). A customer can add the hash of a key they declared exposed in an incident (off by default, withdrawable). Keyshift never tries a collected key against a provider.

## Spend and caps
Provider admin keys never reach Keyshift. Your own runner reads costs (and caps, where a provider exposes them) and sends daily dollar totals and cap amounts only.
