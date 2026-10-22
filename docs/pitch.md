# Keyshift pitch (keep short and current)

**One-liner:** Every AI key you run, found, capped and rotated. And when something upstream gets hit, the list of what to rotate first. Keyshift never holds a key.

**Problem:** AI apps run on a handful of provider keys spread across hosts, CI, laptops and agent configs. Keys leak through browser bundles, compromised packages, poisoned CI actions and breached hosts. Spend is the only ground truth that a key is being abused, and provider usage data arrives late.

**Why now:** agents and MCP servers multiply keys on developer machines; supply-chain incidents (packages, images, CI actions) expose every secret in the runtime they touch; hosts that store env vars are targets.

**Product (built):** free in-browser scanner; inventory by fingerprint; exposure and risk score; rotation policies and zero-downtime playbooks; spend tracking and spike alerts; cap states and worst-case loss; incident mode for hosts, packages, images, CI workflows, tools and vendors with blast radius and evidence states; blast-radius map; local CLI for agent configs; known-leak check by k-anonymity; tamper-evident audit log and evidence export; Whop billing ($99 Startup, $299 Growth).

**Moat (to be earned):** a known-leak hash corpus (gated on legal review), coverage of agent and MCP configs, and verified controls (caps read from providers by the customer's own runner).

**Traction:** none yet. Fill only from `/app/admin` with the date. Never estimate.

**Competitors:** see `docs/competitors.md` (checked 2026-10-22, mostly secondary sources).

**Risks (stated plainly):**
- Secret-management or code-scanning vendors could add AI-key detection.
- Providers could improve caps, scoped keys and automatic revocation (they already revoke keys found in public GitHub repos).
- A small-team price limits revenue per customer; the gateway/control-plane story needs demonstrated demand.
- A security vendor must earn trust: one incident in Keyshift's own pipeline would be severe.
- The leak corpus carries legal and reputational risk if sourced carelessly.

**Suggested milestones (owner to adjust):** 20 scans by people outside your circle, 5 design partners, 3 paying customers, 1 documented case where Keyshift caught a real spike or exposure.

**Use of funds:** to be written by the owner once traction exists.
