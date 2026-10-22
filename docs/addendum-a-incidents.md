# Keyshift Addendum A: Compromised-Source Response

Companion to `keyshift-master.md`. Read the master first. Where this file conflicts with the master, **this file wins**. It replaces master section 5.6 (Incident mode) and adds a data model, algorithms, screens and acceptance tests.

---

## 1. Why this exists

A review of a long list of October 2026 security incidents (as summarised in a social post, not independently verified) showed that most of them are one problem: **something that held or could read your secrets was compromised**. Only some were hosts. The rest were a package, a container image, a CI workflow, a binary or a plugin.

| What got compromised | Example class | What an affected team needs |
|---|---|---|
| A **host** that stores env vars | PaaS / hosting breach | Every key stored there, rotated in order |
| A **package or image** that runs in your service | Malicious npm / PyPI release, poisoned Docker image, AI-proxy releases | Every key visible to the process that ran it |
| A **CI workflow or action** | Malicious GitHub workflow, poisoned action | Every secret exposed to that pipeline |
| A **tool or binary** on a machine | Backdoored CLI, plugin, vendor agent | Every secret on that machine or site |
| A **vendor or service** that held keys | AI tool that exposed API keys | Whether any of *your* keys were in it |

The question is always the same: **which of my keys were in the blast radius, were they live during the window, and what do I rotate first?** That is Keyshift's niche. Generalise incident mode from "a host" to "a compromised source".

### Out of scope (do not build, do not promise)
- Vulnerability or patch management (language runtime or framework CVEs)
- Package vulnerability scanning, lockfile auditing, malware or SBOM analysis
- PKI, certificate-authority or network-access trust incidents
- Identity and backup-account takeover (beyond the AI and database keys nearby)
- Proving a key was *stolen*. Keyshift can show **exposed**, and show **abuse signals** from spend. It cannot show theft.

Marketing and in-app copy must respect these limits. Say "exposed", never "stolen" or "compromised" about a user's key unless the user marks it so.

---

## 2. Principles specific to this feature

1. **Facts only from the vendor.** Keyshift never states details of a real incident (who, when, how, what was taken) unless the user typed them in or they come from a linked vendor statement. Anything sourced only from social media is labelled **Unverified**.
2. **Zero custody still holds.** Incident mode uses fingerprints, locations and dates. No raw values.
3. **Fast beats complete.** Declaring an incident must take under 60 seconds with three inputs: what kind of source, its name, and (optionally) the time window.
4. **Show uncertainty.** Every key in an incident carries an evidence state (section 5), not a bare red flag.

---

## 3. Data model changes

Extends master section 4. Enable RLS on every new table with the same org-member policy; test with two orgs.

```sql
-- Where code runs and what it can read. A package or tool "sees" every secret
-- in the runtime context it executes in.
alter table key_locations
  add column context text not null default 'runtime',   -- host_store | runtime | build | ci | local_dev
  add column runtime_ref text;                          -- groups locations that share one process/env,
                                                        -- e.g. 'eclipse-worker:production'

create table components (                               -- things that can be compromised
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs on delete cascade,
  kind text not null,          -- host | package | image | workflow | tool | vendor
  name text not null,          -- 'Railway', 'litellm', 'tj-actions/changed-files', 'ovh-cli'
  version text,                -- optional: version or range in use
  ecosystem text,              -- npm | pypi | docker | actions | other
  created_at timestamptz default now(),
  unique (org_id, kind, name)
);
create table component_runtimes (                       -- where a component runs
  component_id uuid references components on delete cascade,
  runtime_ref text not null,                            -- matches key_locations.runtime_ref
  primary key (component_id, runtime_ref)
);

create table incidents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs on delete cascade,
  component_id uuid references components,
  source_kind text not null,                            -- host | package | image | workflow | tool | vendor
  source_name text not null,
  window_start timestamptz,                             -- nullable: unknown
  window_end timestamptz,                               -- nullable: ongoing / unknown
  statement_url text,                                   -- vendor's own advisory, if any
  verification text not null default 'unverified',      -- unverified | vendor_confirmed
  notes text,                                           -- user-typed only
  status text not null default 'open',                  -- open | closed
  opened_by uuid references auth.users,
  created_at timestamptz default now(), closed_at timestamptz
);
create table incident_keys (
  incident_id uuid references incidents on delete cascade,
  key_id uuid references keys on delete cascade,
  evidence text not null,       -- exposed | rotated_before | rotated_after | abuse_signal | not_affected
  priority int not null,        -- computed order, 1 = first
  state text not null default 'to_rotate',              -- to_rotate | rotated | not_affected | accepted_risk
  rotated_at timestamptz, new_fingerprint text,
  primary key (incident_id, key_id)
);
```

**Rotation history is required.** Every rotation writes a `rotations` row (master section 4) with `old_fingerprint`, `new_fingerprint` and a timestamp. Exposure-window logic reads from it.

---

## 4. Blast radius algorithm

```ts
// A component can read every secret in any runtime it runs in.
function blastRadius(component, locations, componentRuntimes) {
  const runtimes = new Set(componentRuntimes.map(r => r.runtime_ref));
  const hostScoped = component.kind === 'host';
  return locations.filter(l =>
    hostScoped ? l.host.toLowerCase() === component.name.toLowerCase()   // everything stored on that host
               : runtimes.has(l.runtime_ref)                              // everything in the process that ran it
  ); // -> group by key_id
}
```

Rules:
- For `host`, the radius is every location whose host matches (this is the old behaviour).
- For `package`, `image`, `workflow`, `tool`: the radius is every key with a location in the runtime(s) the component runs in. If the user hasn't told Keyshift where the component runs, ask one question: "Where does `<name>` run?" with a multi-select of known runtimes, plus "Not sure (assume all)". "Not sure" selects every runtime in the org.
- `vendor` (a third-party service that held keys): the radius is keys the user says they gave that vendor. Ask "Which of your keys did you give `<name>`?" If unknown, show all keys with a provider match.
- A key that appears in more than one runtime or host is in the radius if **any** location is.

---

## 5. Evidence states (the exposure-window logic)

For each key in the radius, determine its state from the window and its rotation history.

```ts
type Evidence = 'exposed' | 'rotated_before' | 'rotated_after' | 'abuse_signal' | 'not_affected';

function evidenceFor(key, incident, rotations, spendFlags): Evidence {
  const { window_start: s, window_end: e } = incident;           // either may be null (unknown)
  // The fingerprint that was live at a moment is the one set by the latest rotation at or before it.
  const liveAt = (t) => /* fingerprint active at time t, from rotations + current fingerprint */;
  const abuse = spendFlags.some(f => (!s || f.day >= s) && (!e || f.day <= e + 2*DAY));
  if (abuse) return 'abuse_signal';
  if (s && e) {
    // Window fully known
    if (key.created_at > e)                    return 'not_affected';     // key didn't exist yet
    if (liveAt(s) !== liveAt(e))               return 'exposed';          // key changed mid-window: old value was exposed
    const rotatedAfter = key.last_rotated_at && key.last_rotated_at > e;
    if (rotatedAfter && liveAt(s) !== key.current_fingerprint) return 'rotated_after';  // old value was live in window
    return 'exposed';
  }
  if (s && !e) {
    // Window open or unknown end: anything live since s is exposed
    return (key.created_at <= now) ? 'exposed' : 'not_affected';
  }
  if (!s) return 'exposed';   // unknown window: assume exposed
}
```

Semantics (keep these exact, because the copy depends on them):
- **exposed:** the value that was live during the window is still the current value. Rotate now.
- **rotated_after:** the value that was live during the window was later replaced. The *old* value is dead only if it was revoked at the provider. Prompt: "Confirm the old key was revoked", with a checkbox. Until confirmed, keep it in the list as low priority.
- **rotated_before:** the key was replaced before the window began. Not affected by this incident.
- **abuse_signal:** a spend spike fell inside the window (plus 2 days). Highest priority. Copy: "Spend spiked during the window. Rotate first and check provider usage."
- **not_affected:** the key did not exist during the window.

Never present `abuse_signal` as proof of theft. The label is **"Unusual spend during the window"**.

### Priority order for the checklist
Sort ascending by `rank`:

```
rank = 0  if abuse_signal
     = 1  if exposed and (any location exposure in {public, hardcoded})
     = 2  if exposed and AI key
     = 3  if exposed and non-AI secret
     = 4  if rotated_after and old key not yet confirmed revoked
     = 9  otherwise
```
Break ties by `monthSpend` descending (more money at risk first), then by number of hosts (keys on several hosts first, since they need coordinated updates).

---

## 6. Screens and flows

### 6.1 "Declare an incident" (replaces the old host picker)
One screen, three inputs, one button.
1. **What was affected?** Segmented choice: *Host* · *Package or image* · *CI workflow* · *Tool or binary* · *A service that held my keys*.
2. **Name.** Autocomplete from components already known to the org and from hosts. Free text allowed.
3. **When?** Optional. "I don't know yet" is the default. Otherwise start and end dates (end may be "still ongoing").
4. Optional: link to the vendor's statement. If present, `verification = vendor_confirmed` only when the user ticks "This is the vendor's own statement". Otherwise `unverified`.

Then ask the single follow-up from section 4 (where does it run / which keys) if needed. Then show the checklist.

### 6.2 Incident checklist
- Header: source, window, verification badge, progress bar (`n of N rotated`).
- Keys grouped by evidence with the priority order from section 5. Each row: label, provider, `prefix…last4`, other hosts it also lives on, evidence badge, **Playbook** button (master section 5.5), tick box.
- Row for a `rotated_after` key shows "Confirm old key revoked" checkbox.
- Footer actions: *Record ticked as rotated today* (batch; writes `rotations` rows with new fingerprint if the user re-scans, else timestamp only), *Copy status update*, *Close incident* (disabled until every row is rotated, not_affected or accepted_risk; accepted risk requires a one-line reason).
- Beyond-the-keys checklist, shown as non-blocking tips, adapted by source kind:
  - host: database passwords and connection strings stored there; deploy tokens last.
  - package/image: pin or remove the version, rebuild from a clean base, redeploy, then rotate (rotating before rebuilding means the new key goes straight back to the bad code).
  - workflow: delete the workflow run logs and caches, review repo and org secrets, check recent pushes and new deploy keys.
  - tool/binary: reinstall from a trusted source and check for new credentials or persistence on that machine.
  - vendor: check the vendor's own dashboard for key usage and revoke any key you shared.
- **Order matters for packages and images:** "Rebuild clean, then rotate" is a visible first step. Do not let the user mark keys rotated before they tick "Clean build deployed", but allow an override ("I already did this").

### 6.3 Status update (copy button)
Generate from structured data; never invent facts.

```
Incident update (<date>): <source_name> (<source_kind>) — <verification label>.
<if statement_url> Vendor statement: <url>
Window: <start> to <end | unknown>.
Progress: <rotated>/<total> keys rotated. <abuse_count> showed unusual spend.
Remaining: <label list>.
Next update: <user-set>
```
`verification label` is "vendor-confirmed" or "unverified report". No other claims.

### 6.4 Blast radius map (new view under Keys)
A table of **runtimes** (`runtime_ref`) with columns: AI keys in it, other secrets in it, hosts, components known to run there. Highlight any runtime holding **3 or more AI keys** with the advice below. This is the "reduce the damage before it happens" view.

**Blast radius advice (rule-based, shown per runtime):**
- One provider key per service and per environment. Don't share one key across prod, preview and local.
- Cap spend at the provider for every AI key in a shared runtime.
- Keep keys server-side; never behind a public prefix.
- Prefer scoped or project keys over account-wide keys where the provider offers them.
- A proxy or gateway that holds many provider keys (an AI gateway, for example) is a concentrated target. Label such components `high concentration` and suggest per-key spend caps and a tight rotation policy.

This is the only prevention-flavoured feature. It limits damage, it does not detect malware.

### 6.5 Open incidents everywhere
- Overview: a banner "N open incidents" with the progress of each.
- Weekly digest and Slack: include open incidents and rotation progress. Send an instant Slack message when an incident is declared and when it is closed.
- Keys table: an **incident** chip on any key in an open incident.

---

## 7. Public scanner extension (Phase 0.6, after Phase 0 ships)

Add one more section to the free scanner. It stays entirely client-side and obeys the same CSP and no-network rules as master section 6.

**"If something running in this service were compromised, what would it see?"**
- After a scan, show: "Everything in this file is readable by any code that runs in this service: **N AI keys, M other secrets**." Then the blast radius advice from section 6.4 as three short bullets.
- Add a second share-card variant: "Blast radius: N AI keys in one place." Counts and provider names only. No fingerprints, no last 4.
- Rationale: it ties the scanner to every supply-chain headline, and it is the clearest way to make the risk concrete.

Do not claim to detect any specific malicious package. This is about what a compromise *would* expose.

---

## 8. Incident content feed (later, optional)

Keyshift may later publish a curated feed of public incidents so users can declare one in a click. Rules, if built:
- Every entry links to the **vendor's own statement**. No statement means label it "Unverified report" and show the report's link instead.
- Show only facts from the statement: what the vendor says was affected and the vendor's advised actions. No speculation, no severity ratings of Keyshift's own.
- Entries are written and approved by a person. Do not auto-generate them.
- Each entry is a template that pre-fills section 6.1 (source kind, name, window if stated).

Until a feed exists, users declare incidents manually. The feature must work well without it.

---

## 9. Build order (replaces Phase 5 in master section 9)

| Phase | What | Done when |
|---|---|---|
| **5a** | Schema changes (section 3), `blastRadius` and `evidenceFor` with unit tests, "Declare an incident" flow for **host** and **package/image** | Acceptance tests A1–A6 pass |
| **5b** | Workflow, tool and vendor kinds; status update; open-incident banner; Slack messages | A7–A9 pass |
| **5c** | Blast radius map and advice (section 6.4) | A10 passes |
| **5d** | Host connectors (env var **names** only) and GitHub App, as in the master | Master Phase 5 criteria |
| **0.6** | Public scanner "what would it see?" extension (section 7), any time after Phase 0 ships | A11 passes, zero network requests still true |
| **Later** | Curated incident feed (section 8) | Editorial process agreed first |

Phase 5a is the highest-value slice. Build it before the GitHub App.

---

## 10. Acceptance tests (fake values only)

Seed an org with three runtimes: `web:production` (OpenAI, Anthropic), `worker:production` (Anthropic, Higgsfield, Supabase service key), `ci:main` (OpenAI via an Actions secret).

- **A1. Host radius.** Declare a host incident for the host that stores `web:production` and `worker:production`. Radius contains every key on that host and no key stored only on `ci:main`.
- **A2. Package radius.** Declare package `litellm` running in `worker:production` only. Radius is exactly the worker's keys. Declaring it with "Not sure" selects all runtimes.
- **A3. Shared key.** A key on two hosts is in the radius if either matches, and its row lists the other host.
- **A4. Evidence, rotated before.** Key rotated 10 days before `window_start` → `rotated_before`, excluded from the to-do list.
- **A5. Evidence, rotated after.** Key replaced after `window_end` → `rotated_after`, low priority, with the "confirm old key revoked" checkbox.
- **A6. Evidence, abuse.** A flagged spend spike inside the window → `abuse_signal`, ranked first; label reads "Unusual spend during the window" and never says "stolen".
- **A7. Unknown window.** No dates → every key in the radius is `exposed`.
- **A8. Rebuild first.** For a package incident, the "Record as rotated" action is blocked until "Clean build deployed" is ticked or overridden.
- **A9. Status text.** The generated update contains no fact the user did not supply. With no statement URL it says "unverified report".
- **A10. Concentration.** A runtime with 3 or more AI keys is highlighted and shows the advice list.
- **A11. Public scanner.** After scanning a fixture with 4 AI keys and 1 database URL, the page says "4 AI keys, 1 other secret". The share card contains no fingerprint or last 4. A Playwright run records zero network requests.
- **A12. Privacy.** No incident table or log line contains a raw secret value. Search the database dump and application logs for the test values.

---

## 11. Copy guidelines for this feature

- Say **exposed**, **in the blast radius**, **unusual spend**. Avoid **stolen**, **hacked**, **breached** about a customer's key.
- Never name a company as breached unless the user typed it or it links to that company's own statement.
- Tone: calm and specific. The user is already stressed. Lead with the next action ("Rebuild clean, then rotate these 4 keys first").
- Never imply Keyshift prevents supply chain attacks. It shortens the response and limits the damage.

---

## 12. Later ideas (not for the MVP)

- **Canary keys:** a deliberately fake provider key placed in env files, with an alert if it is ever used. Needs provider-side cooperation or a monitored endpoint. Evaluate carefully before promising.
- **Component inventory import:** read a lockfile or Dockerfile locally to list which components run in which runtime, so "where does `<name>` run?" is auto-answered. Names and versions only, no vulnerability analysis.
- **Post-incident report:** a one-page summary from the incident record (timeline, keys rotated, evidence states) for customers or auditors.
