#!/usr/bin/env node
// keyshift: find AI provider keys on this machine. Zero dependencies. Makes NO network call unless you pass --push,
// or run `keyshift mcp` with KEYSHIFT_TOKEN set.
// What it reads, prints and sends: docs/privacy-design.md. It never prints or sends a key value.
import { readFileSync, statSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, relative, resolve, basename, sep } from "node:path";
import { homedir, platform } from "node:os";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline";

const VERSION = "0.2.0";

/* ===== detection: copied verbatim from public/scanner.html (a test keeps them equal) ===== */

const DETECTORS = [
  { provider: 'anthropic',   pattern: /sk-ant-(?:api\d{2}|admin\d{2})-[A-Za-z0-9_\-]{20,}/g },
  { provider: 'openrouter',  pattern: /sk-or-v1-[a-f0-9]{64}/g },
  { provider: 'openai',      pattern: /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_\-]{20,}/g },
  { provider: 'openai',      pattern: /sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/g },
  { provider: 'groq',        pattern: /gsk_[A-Za-z0-9]{40,}/g },
  { provider: 'xai',         pattern: /xai-[A-Za-z0-9]{40,}/g },
  { provider: 'gemini',      pattern: /AIza[0-9A-Za-z_\-]{35}/g },
  { provider: 'replicate',   pattern: /r8_[A-Za-z0-9]{30,}/g },
  { provider: 'huggingface', pattern: /hf_[A-Za-z0-9]{30,}/g },
  { provider: 'perplexity',  pattern: /pplx-[A-Za-z0-9]{40,}/g },
  { provider: 'together',    pattern: /tgp_v1_[A-Za-z0-9_\-]{30,}/g },
  { provider: 'fireworks',   pattern: /fw_[A-Za-z0-9]{20,}/g },
  { provider: 'elevenlabs',  pattern: /\bsk_[a-f0-9]{48}\b/g },
  { provider: 'supabase',    pattern: /sb_secret_[A-Za-z0-9_\-]{20,}/g },
  { provider: 'stripe',      pattern: /(?:sk|rk)_live_[A-Za-z0-9]{20,}/g },
  { provider: 'aws',         pattern: /AKIA[0-9A-Z]{16}/g },
  { provider: 'github',      pattern: /(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{30,}/g },
  { provider: 'database',    pattern: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:'"@\/]+:[^\s'"@]+@[^\s'"]+/g },
  { provider: 'openai',      pattern: /sk-[A-Za-z0-9]{32,}/g, generic: true },
];
const NAME_RULES = [
  [/ANTHROPIC|CLAUDE/, 'anthropic'], [/OPENROUTER/, 'openrouter'], [/OPENAI/, 'openai'],
  [/GEMINI|GOOGLE_(AI|GENAI|API)/, 'gemini'], [/GROQ/, 'groq'], [/XAI|GROK/, 'xai'],
  [/REPLICATE/, 'replicate'], [/(^|_)HF_|HUGGING/, 'huggingface'], [/ELEVEN/, 'elevenlabs'],
  [/(^|_)FAL(_|$)/, 'fal'], [/PERPLEXITY|PPLX/, 'perplexity'], [/DEEPSEEK/, 'deepseek'],
  [/MISTRAL/, 'mistral'], [/COHERE/, 'cohere'], [/TOGETHER/, 'together'],
  [/FIREWORKS/, 'fireworks'], [/HIGGSFIELD/, 'higgsfield'], [/RUNWAY/, 'runway'],
  [/STABILITY/, 'stability'], [/SUPABASE_SERVICE/, 'supabase'], [/STRIPE_SECRET/, 'stripe'],
];
const PUBLIC_PREFIX = /^(NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|NUXT_PUBLIC_|PUBLIC_|GATSBY_)/;
const PLACEHOLDER = /x{6,}|your[_-]?(api|key)|example|changeme|<[^>]*>|\.\.\.|\$\{[^}]*\}|^\$[A-Za-z_]/i;
/* Values that are never a live key: filler, code that only refers to a key, and local databases with stock passwords. */
const FAKE = /(.)\1{5,}|1234567890|0123456789|abcdefghij|dummy|fake|placeholder|redacted|replace[_-]?me|insert[_-]/i;
const NOT_A_VALUE = /^(?:https?:|arn:|op:|vault:|file:|projects\/|secrets?\/|\.{0,2}\/)|^[a-z]+(?:[_-][a-z]+)*[_-]?v?\d{0,2}$/i;
const LOCAL_DB = /@(?:localhost|127\.|0\.0\.0\.0|\[::1\]|host\.docker\.internal)|:(?:postgres|password|passwd|pass|root|admin|secret|user|test|pw|mysecretpassword)@/i;
const WEB_GOOGLE = /authDomain|firebaseapp\.com|messagingSenderId|firebase_url|current_key|maps\.googleapis\.com/;
const NON_AI = new Set(['stripe','aws','github','database','supabase','google']);
const CODE_EXT = /\.(js|mjs|cjs|jsx|ts|tsx|py|go|rb|java|kt|swift|php|rs|cs|json|ya?ml|toml|ipynb|sh|vue|svelte)$/i;
const PREFIX_RE = /^(sk-ant-(?:api|admin)\d{2}|sk-or-v1|sk-proj|sk-svcacct|sk-admin|gsk|xai|AIza|r8|hf|pplx|tgp_v1|fw|sk_live|rk_live|AKIA|ghp|gho|ghs|github_pat|postgresql|postgres|mysql|mongodb\+srv|mongodb|redis|sk)/;
const LABELS = {google:'Google (Firebase or Maps)',openai:'OpenAI',anthropic:'Anthropic',gemini:'Google Gemini',openrouter:'OpenRouter',groq:'Groq',xai:'xAI',replicate:'Replicate',huggingface:'Hugging Face',perplexity:'Perplexity',together:'Together',fireworks:'Fireworks',elevenlabs:'ElevenLabs',fal:'fal',deepseek:'DeepSeek',mistral:'Mistral',cohere:'Cohere',higgsfield:'Higgsfield',runway:'Runway',stability:'Stability',supabase:'Supabase service role',stripe:'Stripe',aws:'AWS',github:'GitHub',database:'Database URL'};

function nameRule(name){ if(!name) return null; const u=name.toUpperCase(); for(const [re,p] of NAME_RULES) if(re.test(u)) return p; return null; }

/* A value matched only by its variable name must also look like a key: one unbroken token with letters and digits, not an expression. */
function looksLikeKey(v){
  return /^[A-Za-z0-9_\-.:+\/=~]{16,}$/.test(v) && /\d/.test(v) && /[A-Za-z]/.test(v) && new Set(v).size>=5
    && !NOT_A_VALUE.test(v) && (!v.includes('.') || v.startsWith('eyJ'));
}
function lineAt(text, idx){
  const start = text.lastIndexOf('\n', idx-1)+1;
  let end = text.indexOf('\n', idx); if(end<0) end=text.length;
  const lineNo = text.slice(0,start).split('\n').length;
  return { line: text.slice(start,end), col: idx-start, lineNo };
}
const ENV_RE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
function readName(line, col){
  const env = line.match(ENV_RE);
  if(env && line.indexOf('=') < col) return { name: env[1], envStyle: true };
  const before = line.slice(0,col);
  const m = before.match(/["']?([A-Za-z_$][A-Za-z0-9_$]*)["']?\s*[:=]\s*["'`]?\s*$/);
  if(m) return { name: m[1].replace(/^(export|const|let|var)$/,''), envStyle:false };
  return { name: null, envStyle:false };
}
function looksLikeCode(line, col, len){
  const pre=line[col-1], post=line[col+len];
  const quoted = /["'`]/.test(pre||'') && /["'`]/.test(post||'');
  const other = /[();]|=>|\b(new|const|let|var|import|return|def|function)\b/.test(line);
  return quoted && other;
}
function prefixOf(v){ const m=v.match(PREFIX_RE); return m?m[1]:null; }

/* Returns findings without raw values; hash(value) is async (sha256 hex). */
async function scanText(text, source, hash){
  const claimed=[]; const raw=[];
  const overlaps=(a,b)=>claimed.some(([s,e])=>a<e&&b>s);
  for(const d of DETECTORS){
    d.pattern.lastIndex=0; let m;
    while((m=d.pattern.exec(text))){
      const s=m.index, e=s+m[0].length;
      if(overlaps(s,e)) continue;
      claimed.push([s,e]); raw.push({value:m[0], idx:s, provider:d.provider, generic:!!d.generic, byName:false});
    }
  }
  // variable-name fallback
  const lineRe=/^[ \t]*[{,]?[ \t]*(?:export\s+)?(?:(?:const|let|var)\s+)?["']?([A-Za-z_][A-Za-z0-9_]*)["']?[ \t]*[=:][ \t]*["']?([^\s"'#]+)["']?/gm; let m;
  while((m=lineRe.exec(text))){
    const name=m[1], val=m[2].replace(/[,;]+$/,''); if(!/KEY|TOKEN|SECRET/i.test(name) || !looksLikeKey(val)) continue;
    const p=nameRule(name); if(!p) continue;
    const s=m.index+m[0].lastIndexOf(val), e=s+val.length;
    if(overlaps(s,e)) continue;
    claimed.push([s,e]); raw.push({value:val, idx:s, provider:p, byName:true});
  }
  const out=new Map();
  for(const r of raw){
    if(PLACEHOLDER.test(r.value) || FAKE.test(r.value) || (r.provider==='database' && LOCAL_DB.test(r.value))) continue;
    const {line,col,lineNo}=lineAt(text,r.idx);
    const {name,envStyle}=readName(line,col);
    let provider=r.provider; const nr=nameRule(name);
    if(nr && (r.generic || r.byName)) provider=nr;
    // Firebase and Maps web keys are meant to be in the page: listed, never called exposed.
    const web = r.value.startsWith('AIza') && nr!=='gemini' && (/FIREBASE|MAPS/i.test(name||'') || WEB_GOOGLE.test(text.slice(Math.max(0,r.idx-400),r.idx+500)));
    if(web) provider='google';
    let exposure=null;
    if(!web && name && PUBLIC_PREFIX.test(name)) exposure='public';
    const hard = !web && (CODE_EXT.test(source||'') || (!envStyle && looksLikeCode(line,col,r.value.length)));
    const fingerprint = await hash(r.value);
    const f = { provider, isAI: !NON_AI.has(provider), fingerprint, prefix: r.byName?null:prefixOf(r.value), last4: r.value.slice(-4), locations: [] };
    r.value=null; // drop the raw value
    const loc={ source: source||'pasted', variable: name, line: lineNo, public: exposure==='public', hardcoded: hard };
    if(out.has(fingerprint)) out.get(fingerprint).locations.push(loc); else { f.locations.push(loc); out.set(fingerprint,f); }
  }
  return [...out.values()].map(f=>({...f, public:f.locations.some(l=>l.public), hardcoded:f.locations.some(l=>l.hardcoded)}));
}
function keyScore(f){
  if(f.public && f.hardcoded) return 50;
  if(f.public) return 40; if(f.hardcoded) return 30; return 0;
}
function overallScore(findings){
  const s=findings.map(keyScore).sort((a,b)=>b-a); if(!s.length) return 0;
  return Math.min(100, Math.round(s[0] + 0.25*s.slice(1).reduce((a,b)=>a+b,0)));
}
function levelOf(score){ return score>=60?'Critical':score>=30?'Elevated':'Healthy'; }
function median(a){ const s=[...a].sort((x,y)=>x-y), m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2; }
function isSpike(history, today, k=4){
  if(history.length<7) return false;
  const h=history.slice(-14), med=median(h);
  const mad=median(h.map(v=>Math.abs(v-med)))*1.4826 || med*0.25;
  return today>med+k*mad && today>1.8*med && today-med>5;
}

/* ===== end of copied detection ===== */

const sha256 = async (v) => createHash("sha256").update(v).digest("hex");
const HOME = homedir();
const tilde = (p) => (p.startsWith(HOME) ? "~" + p.slice(HOME.length) : p);
const MAX = 2 * 1024 * 1024;

// Where agent and AI tools keep config. BEST EFFORT: locations change between versions; check each tool's own docs.
// Listed 2026-10-22 from the tools' docs as known then; not re-verified for this release.
function homeCandidates() {
  const mac = platform() === "darwin", win = platform() === "win32";
  const appData = process.env.APPDATA || join(HOME, "AppData", "Roaming");
  const c = [
    ["claude_desktop", mac ? join(HOME, "Library/Application Support/Claude/claude_desktop_config.json") : win ? join(appData, "Claude/claude_desktop_config.json") : join(HOME, ".config/Claude/claude_desktop_config.json")],
    ["claude_code", join(HOME, ".claude.json")], ["claude_code", join(HOME, ".claude/settings.json")],
    ["cursor", join(HOME, ".cursor/mcp.json")],
    ["vscode", mac ? join(HOME, "Library/Application Support/Code/User/mcp.json") : win ? join(appData, "Code/User/mcp.json") : join(HOME, ".config/Code/User/mcp.json")],
    ["windsurf", join(HOME, ".codeium/windsurf/mcp_config.json")],
    ["zed", join(HOME, ".config/zed/settings.json")],
    ["codex", join(HOME, ".codex/config.toml")],
    ["gemini_cli", join(HOME, ".gemini/settings.json")],
    ["shell", join(HOME, ".zshrc")], ["shell", join(HOME, ".bashrc")], ["shell", join(HOME, ".bash_profile")], ["shell", join(HOME, ".profile")], ["shell", join(HOME, ".zprofile")], ["shell", join(HOME, ".config/fish/config.fish")],
    ["aws", join(HOME, ".aws/credentials")], ["npm", join(HOME, ".npmrc")], ["pypi", join(HOME, ".pypirc")], ["netrc", join(HOME, ".netrc")],
  ];
  return c.filter(([, p]) => existsSync(p)).map(([tool, path]) => ({ tool, path, scope: "home" }));
}

const PROJECT_FILE = /^(\.env(\..*)?|docker-compose.*\.ya?ml|compose.*\.ya?ml|\.mcp\.json|mcp\.json|settings(\.local)?\.json|\.npmrc|config\.toml)$/;
const AGENT_DIRS = /(^|\/)(\.cursor|\.vscode|\.claude|\.gemini|\.codex|\.zed)\//;
function toolFor(rel) {
  if (/(^|\/)\.cursor\//.test(rel)) return "cursor";
  if (/(^|\/)\.vscode\//.test(rel)) return "vscode";
  if (/(^|\/)\.claude\/|(^|\/)\.mcp\.json$/.test(rel)) return "claude_code";
  if (/(^|\/)\.gemini\//.test(rel)) return "gemini_cli";
  if (/(^|\/)\.codex\//.test(rel)) return "codex";
  if (/(^|\/)\.github\/workflows\//.test(rel)) return "ci";
  return null;
}
function projectFiles(root) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let ents = []; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name === "node_modules" || e.name === ".git" || e.name === ".next" || e.name === "dist" || e.name === "build" || e.name === "vendor") continue;
      const p = join(dir, e.name), rel = relative(root, p).split(sep).join("/");
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.isFile() && (PROJECT_FILE.test(e.name) && (!/^settings|^config\.toml$|^mcp\.json$/.test(e.name) || AGENT_DIRS.test(rel)) || /(^|\/)\.github\/workflows\/.+\.ya?ml$/.test(rel))) out.push({ tool: toolFor(rel), path: p, scope: "project", rel });
    }
  };
  walk(root, 0);
  return out;
}

function git(args, cwd) { try { execFileSync("git", args, { cwd, stdio: "ignore", timeout: 3000 }); return true; } catch (e) { return e && e.status === 1 ? false : null; } }
function gitState(path) {
  const cwd = dirname(path);
  if (git(["rev-parse", "--is-inside-work-tree"], cwd) !== true) return { tracked: null, ignored: null };
  return { tracked: git(["ls-files", "--error-unmatch", "--", basename(path)], cwd), ignored: git(["check-ignore", "-q", "--", basename(path)], cwd) };
}
function modeOf(path) { try { return platform() === "win32" ? null : "0" + (statSync(path).mode & 0o777).toString(8); } catch { return null; } }

/** Inline secret inside an "env" block of an MCP/agent JSON config (vs referenced indirectly). */
function inlineEnvLines(text) {
  const lines = new Set();
  let j; try { j = JSON.parse(text); } catch { return lines; }
  const vals = [];
  const visit = (o) => { if (!o || typeof o !== "object") return; for (const [k, v] of Object.entries(o)) { if (k === "env" && v && typeof v === "object") for (const x of Object.values(v)) if (typeof x === "string") vals.push(x); else visit(v); else visit(v); } };
  visit(j);
  const rows = text.split("\n");
  rows.forEach((r, i) => { if (vals.some((v) => v.length >= 8 && r.includes(v))) lines.add(i + 1); });
  return lines;
}

export async function scan({ root = process.cwd(), home = true, extra = [] } = {}) {
  const files = [...projectFiles(resolve(root)), ...(home ? homeCandidates() : []), ...extra.map((p) => ({ tool: null, path: resolve(p), scope: "file", rel: p }))];
  const findings = [];
  for (const f of files) {
    let st; try { st = statSync(f.path); } catch { continue; }
    if (!st.isFile() || st.size > MAX) continue;
    const text = readFileSync(f.path, "utf8");
    const inline = /\.json$/.test(f.path) ? inlineEnvLines(text) : new Set();
    const fm = modeOf(f.path);
    const g = f.scope === "home" ? { tracked: null, ignored: null } : gitState(f.path);
    for (const k of await scanText(text, basename(f.path), sha256)) {
      for (const loc of k.locations) {
        findings.push({
          provider: k.provider, isAI: k.isAI, fingerprint: k.fingerprint, prefix: k.prefix, last4: k.last4,
          file: f.scope === "home" ? tilde(f.path) : (f.rel || relative(root, f.path)), line: loc.line, varName: loc.variable,
          tool: f.tool || (/\.zshrc|\.bashrc|profile|fish/.test(f.path) ? "shell" : null),
          exposure: loc.public ? "public" : (loc.hardcoded && !/\.json$/.test(f.path)) ? "hardcoded" : null,
          agentReadable: inline.has(loc.line) || (f.tool && !["shell", "aws", "npm", "pypi", "netrc", "ci"].includes(f.tool) && /\.(json|toml)$/.test(f.path)) || false,
          fileMode: fm, worldReadable: !!fm && (parseInt(fm, 8) & 0o004) !== 0, gitTracked: g.tracked, gitIgnored: g.ignored,
        });
      }
    }
  }
  return { files: files.length, findings };
}

const ADVICE = {
  agentReadable: "Keep keys out of agent configs: inject them at runtime from a secret store or your environment instead of writing them inline.",
  worldReadable: "Restrict the file to your user: chmod 600 <file>.",
  gitTracked: "This file is in git, so the key is in its history: rotate it, remove the file from git and add it to .gitignore.",
  public: "A public prefix ships this key to browsers: rotate it and call the provider from your server.",
  shared: "One key per tool or project, each with a spend cap. Never paste keys into prompts or chat.",
};
function flagsOf(f) { return [f.agentReadable && "agent-readable inline key", f.worldReadable && `world-readable ${f.fileMode}`, f.gitTracked && "tracked in git", f.exposure === "public" && "public prefix", f.exposure === "hardcoded" && "hardcoded", f.gitTracked === false && f.gitIgnored === false && /(^|\/)\.env/.test(f.file) && "not in .gitignore"].filter(Boolean); }

function report(r) {
  const out = [];
  out.push(`keyshift ${VERSION}: looked at ${r.files} file${r.files === 1 ? "" : "s"}, found ${r.findings.length} secret${r.findings.length === 1 ? "" : "s"}. Nothing was sent anywhere.`);
  if (!r.findings.length) return out.join("\n");
  out.push("");
  for (const f of r.findings) {
    const flags = flagsOf(f);
    out.push(`${flags.length ? "!" : "·"} ${f.varName ?? PROVIDER_LABEL(f.provider)}  ${PROVIDER_LABEL(f.provider)}${f.isAI ? "" : " (other secret)"}  ${(f.prefix ?? "") + "…" + f.last4}  ${f.file}:${f.line}${f.tool ? `  [${f.tool}]` : ""}`);
    if (flags.length) out.push(`    ${flags.join(", ")}`);
  }
  const advice = new Set();
  for (const f of r.findings) { if (f.agentReadable) advice.add(ADVICE.agentReadable); if (f.worldReadable) advice.add(ADVICE.worldReadable); if (f.gitTracked) advice.add(ADVICE.gitTracked); if (f.exposure === "public") advice.add(ADVICE.public); }
  advice.add(ADVICE.shared);
  out.push("", "What to do:", ...[...advice].map((a) => `  - ${a}`));
  return out.join("\n");
}
const PROVIDER_LABEL = (p) => ({ google: "Google (Firebase or Maps)", openai: "OpenAI", anthropic: "Anthropic", gemini: "Google Gemini", openrouter: "OpenRouter", groq: "Groq", xai: "xAI", replicate: "Replicate", huggingface: "Hugging Face", perplexity: "Perplexity", together: "Together", fireworks: "Fireworks", elevenlabs: "ElevenLabs", fal: "fal", deepseek: "DeepSeek", mistral: "Mistral", cohere: "Cohere", higgsfield: "Higgsfield", runway: "Runway", stability: "Stability", supabase: "Supabase service role", stripe: "Stripe", aws: "AWS", github: "GitHub", database: "Database URL" })[p] ?? p;

/** The ONLY data --push sends, per finding. Documented in docs/privacy-design.md and checked by a test. */
export function pushPayload(r, runtime) {
  return { keys: r.findings.map((f) => ({ provider: f.provider, fingerprint: f.fingerprint, prefix: f.prefix, last4: f.last4, host: "local", ref: f.file, varName: f.varName, exposure: f.exposure, context: "local_dev", runtimeRef: runtime, tool: f.tool, agentReadable: !!f.agentReadable, fileMode: f.fileMode, gitTracked: f.gitTracked })) };
}

// The bare domain redirects to www, and a redirect drops the token: always call www.
const baseUrl = () => (process.env.KEYSHIFT_URL || "https://www.usekeyshift.dev").replace(/^https:\/\/usekeyshift\.dev/, "https://www.usekeyshift.dev");
async function push(r, runtime) {
  const res = await fetch(new URL("/api/ingest/keys", baseUrl()), { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.KEYSHIFT_TOKEN}` }, body: JSON.stringify(pushPayload(r, runtime)) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`KeyShift answered ${res.status}: ${j.error ?? ""}`);
  return j;
}

/* ===== keyshift mcp: the same scan for a coding agent, over stdio. The agent gets names, places and last 4, never a value. ===== */
const LOCAL_RULES = "KeyShift finds API keys in this project without revealing them. Never ask the developer to paste a key into the chat, never open a file just to read a key, and never print one. Refer to keys by variable name and last 4 characters.";
const SCAN_TOOL = { name: "scan_project", title: "Scan this project for keys", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, description: "Looks for API keys in this project's env, config and agent files, on this machine. Returns the variable, file, line, last 4 characters and what is wrong (tracked in git, readable by agents, shipped to browsers). Never returns a value. Set track to add what it finds to the developer's KeyShift workspace.", inputSchema: { type: "object", additionalProperties: false, properties: { dir: { type: "string", description: "Project folder. Default: the current one." }, include_home: { type: "boolean", description: "Also look at agent configs and shell profiles in the home folder. Ask the developer first. Default false." }, track: { type: "boolean", description: "Also add the keys to the workspace: fingerprints, names and places only. Ask the developer first. Default false." } } } };

export async function mcpAnswer(m) {
  const id = m?.id ?? null, ok = (result) => ({ jsonrpc: "2.0", id, result }), bad = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  const say = (v, isError = false) => ok({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v) }], ...(isError ? { isError: true } : {}) });
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return bad(-32600, "Invalid request");
  if (m.id === undefined) return null;
  const token = process.env.KEYSHIFT_TOKEN;
  const remote = async (msg) => {
    const r = await fetch(new URL("/api/mcp", baseUrl()), { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` }, body: JSON.stringify(msg), signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `KeyShift answered ${r.status}`);
    return j;
  };
  if (m.method === "ping") return ok({});
  if (m.method === "initialize") {
    const known = ["2025-06-18", "2025-03-26", "2024-11-05"], v = m.params?.protocolVersion;
    let more = "";
    if (token) more = await remote({ ...m, id: 1 }).then((r) => "\n" + (r.result?.instructions ?? ""), () => "");
    return ok({ protocolVersion: known.includes(v) ? v : known[0], capabilities: { tools: {} }, serverInfo: { name: "keyshift", title: "KeyShift", version: VERSION }, instructions: LOCAL_RULES + more });
  }
  if (m.method === "tools/list") {
    let rest = [];
    if (token) try { rest = (await remote({ jsonrpc: "2.0", id: 1, method: "tools/list" })).result?.tools ?? []; } catch (e) { console.error("keyshift: workspace tools are unavailable:", e.message); }
    // The local server works out the new key's fingerprint itself, from the file, so the agent never handles it.
    rest = rest.map((t) => { if (t.name !== "mark_rotated") return t; const { new_fingerprint, new_last4, new_prefix, ...p } = t.inputSchema.properties; return { ...t, inputSchema: { ...t.inputSchema, properties: { ...p, new_key_file: { type: "string", description: "The local file that now holds the new key, for example .env.local, so KeyShift can track it. Optional." }, variable: { type: "string", description: "The variable's name in that file" } } } }; });
    return ok({ tools: [SCAN_TOOL, ...rest] });
  }
  if (m.method !== "tools/call") return bad(-32601, "Method not found");
  const name = m.params?.name, a = { ...(m.params?.arguments ?? {}) };
  try {
    if (name === "scan_project") {
      const dir = resolve(typeof a.dir === "string" && a.dir ? a.dir : ".");
      if (!existsSync(dir) || !statSync(dir).isDirectory()) return say("That folder does not exist.", true);
      const r = await scan({ root: dir, home: a.include_home === true });
      const out = { files_checked: r.files, found: r.findings.length, keys: [...r.findings].sort((x, y) => flagsOf(y).length - flagsOf(x).length).map((f) => ({ variable: f.varName, provider: PROVIDER_LABEL(f.provider), ends_in: f.last4, file: f.file, line: f.line, problems: flagsOf(f) })) };
      const advice = Object.entries({ agentReadable: (f) => f.agentReadable, worldReadable: (f) => f.worldReadable, gitTracked: (f) => f.gitTracked, public: (f) => f.exposure === "public" }).filter(([, is]) => r.findings.some(is)).map(([k]) => ADVICE[k]);
      if (advice.length) out.advice = advice;
      if (a.track === true && r.findings.length) {
        if (!token) out.tracked = "Not tracked: no workspace is connected. In KeyShift: Settings, Agents.";
        else out.tracked = await push(r, `local:${basename(dir)}`).then((j) => ({ new: j.added, already_tracked: j.updated }), (e) => `Not tracked: ${e.message}`);
      }
      return say(out);
    }
    if (!token) return say("No workspace is connected. The developer can make a token in KeyShift: Settings, Agents.", true);
    if (name === "mark_rotated" && a.new_key_file) {
      const p = resolve(String(a.new_key_file)), want = String(a.variable ?? "");
      if (!existsSync(p) || statSync(p).size > MAX) return say("That file could not be read.", true);
      const hits = (await scanText(readFileSync(p, "utf8"), basename(p), sha256)).filter((k) => !want || k.locations.some((l) => l.variable === want));
      if (hits.length !== 1) return say(hits.length ? "That file holds several keys. Say which variable is the new one." : "No key was found there. Check the file and variable name, or leave them out.", true);
      Object.assign(a, { new_fingerprint: hits[0].fingerprint, new_last4: hits[0].last4, new_prefix: hits[0].prefix ?? "" });
    }
    delete a.new_key_file; delete a.variable;
    const r = await remote({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: a } });
    return r.error ? bad(r.error.code, r.error.message) : ok(r.result);
  } catch (e) { return say(e?.name === "TimeoutError" ? "KeyShift did not answer in time." : String(e?.message ?? "Something went wrong."), true); }
}
async function serve() {
  let chain = Promise.resolve();
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let m; try { m = JSON.parse(line); } catch { m = null; }
    chain = chain.then(async () => { const r = await mcpAnswer(m); if (r) process.stdout.write(JSON.stringify(r) + "\n"); });
  }
  await chain;
}

async function main(argv) {
  const args = argv.slice(2);
  if (args.includes("--version")) return console.log(VERSION);
  if (!args.length || args[0] === "help" || args.includes("--help")) {
    console.log(`keyshift ${VERSION}\n\nUsage: keyshift scan [dir] [--file path ...] [--no-home] [--json] [--push] [--runtime name] [--fail-on-flags]\n\n  scan            Look for AI provider keys in project env and config files, agent/MCP configs and shell profiles.\n  --no-home       Skip files in your home directory.\n  --json          Print findings as JSON (fingerprints, never values).\n  --push          Send fingerprints and metadata to Keyshift (needs KEYSHIFT_TOKEN; KEYSHIFT_URL defaults to https://www.usekeyshift.dev).\n  --runtime NAME  Runtime label for --push (default: local:<folder name>).\n  --fail-on-flags Exit 1 if any finding is flagged (for CI).\n\n       keyshift mcp\n\n  mcp             Serve a coding agent (Claude Code, Cursor). Set KEYSHIFT_TOKEN to add your workspace.\n\nWithout --push or a token, keyshift makes no network calls.`);
    return;
  }
  if (args[0] === "mcp") return serve();
  if (args[0] !== "scan") { console.error(`Unknown command "${args[0]}". Try: keyshift scan`); process.exitCode = 2; return; }
  const dir = args[1] && !args[1].startsWith("--") ? args[1] : ".";
  const extra = []; args.forEach((a, i) => { if (a === "--file" && args[i + 1]) extra.push(args[i + 1]); });
  const rt = args.includes("--runtime") ? args[args.indexOf("--runtime") + 1] : `local:${basename(resolve(dir))}`;
  const r = await scan({ root: dir, home: !args.includes("--no-home"), extra });
  console.log(args.includes("--json") ? JSON.stringify({ files: r.files, findings: r.findings }, null, 2) : report(r));
  if (args.includes("--push") && r.findings.length) {
    if (!process.env.KEYSHIFT_TOKEN) { console.error("Set KEYSHIFT_TOKEN (Settings → Spend runner → Make a token) to push."); process.exitCode = 1; return; }
    let j; try { j = await push(r, rt); } catch (e) { console.error(e.message); process.exitCode = 1; return; }
    console.log(`Pushed: ${j.added} new, ${j.updated} already tracked${j.leakMatches ? `, ${j.leakMatches} found in the known-leak list (an incident was opened)` : ""}.`);
  }
  if (args.includes("--fail-on-flags") && r.findings.some((f) => flagsOf(f).length)) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("/keyshift") || process.argv[1]?.endsWith("keyshift.mjs")) main(process.argv).catch((e) => { console.error("keyshift failed:", e?.message ?? "unknown error"); process.exitCode = 1; });
