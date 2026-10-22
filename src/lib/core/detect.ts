// Detection (master brief 5.1). Same rules as public/scanner.html; tests/core.test.ts runs the brief's fixtures against both.
// Runs in the browser only: the raw value is hashed and dropped here, and only metadata ever reaches the server.

export type Exposure = "public" | "hardcoded" | null;
export interface Location { source: string; variable: string | null; line: number; public: boolean; hardcoded: boolean }
export interface Finding { provider: string; isAI: boolean; fingerprint: string; prefix: string | null; last4: string; locations: Location[]; public: boolean; hardcoded: boolean }

export const DETECTORS: { provider: string; pattern: RegExp; generic?: boolean }[] = [
  { provider: "anthropic", pattern: /sk-ant-(?:api\d{2}|admin\d{2})-[A-Za-z0-9_\-]{20,}/g },
  { provider: "openrouter", pattern: /sk-or-v1-[a-f0-9]{64}/g },
  { provider: "openai", pattern: /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_\-]{20,}/g },
  { provider: "openai", pattern: /sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/g },
  { provider: "groq", pattern: /gsk_[A-Za-z0-9]{40,}/g },
  { provider: "xai", pattern: /xai-[A-Za-z0-9]{40,}/g },
  { provider: "gemini", pattern: /AIza[0-9A-Za-z_\-]{35}/g },
  { provider: "replicate", pattern: /r8_[A-Za-z0-9]{30,}/g },
  { provider: "huggingface", pattern: /hf_[A-Za-z0-9]{30,}/g },
  { provider: "perplexity", pattern: /pplx-[A-Za-z0-9]{40,}/g },
  { provider: "together", pattern: /tgp_v1_[A-Za-z0-9_\-]{30,}/g },
  { provider: "fireworks", pattern: /fw_[A-Za-z0-9]{20,}/g },
  { provider: "stripe", pattern: /(?:sk|rk)_live_[A-Za-z0-9]{20,}/g },
  { provider: "aws", pattern: /AKIA[0-9A-Z]{16}/g },
  { provider: "github", pattern: /(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{30,}/g },
  { provider: "database", pattern: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:'"@\/]+:[^\s'"@]+@[^\s'"]+/g },
  { provider: "openai", pattern: /sk-[A-Za-z0-9]{32,}/g, generic: true },
];
export const NAME_RULES: [RegExp, string][] = [
  [/ANTHROPIC|CLAUDE/, "anthropic"], [/OPENROUTER/, "openrouter"], [/OPENAI/, "openai"],
  [/GEMINI|GOOGLE_(AI|GENAI|API)/, "gemini"], [/GROQ/, "groq"], [/XAI|GROK/, "xai"],
  [/REPLICATE/, "replicate"], [/(^|_)HF_|HUGGING/, "huggingface"], [/ELEVEN/, "elevenlabs"],
  [/(^|_)FAL(_|$)/, "fal"], [/PERPLEXITY|PPLX/, "perplexity"], [/DEEPSEEK/, "deepseek"],
  [/MISTRAL/, "mistral"], [/COHERE/, "cohere"], [/TOGETHER/, "together"],
  [/FIREWORKS/, "fireworks"], [/HIGGSFIELD/, "higgsfield"], [/RUNWAY/, "runway"],
  [/STABILITY/, "stability"], [/SUPABASE_SERVICE/, "supabase"], [/STRIPE_SECRET/, "stripe"],
];
export const PUBLIC_PREFIX = /^(NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|NUXT_PUBLIC_|PUBLIC_|GATSBY_)/;
export const PLACEHOLDER = /x{6,}|your[_-]?(api|key)|example|changeme|<[^>]*>|\.\.\.|\$\{[^}]*\}|^\$[A-Za-z_]/i;
export const NON_AI = new Set(["stripe", "aws", "github", "database", "supabase"]);
export const PREFIXES = ["sk-ant-api03", "sk-ant-admin01", "sk-or-v1", "sk-proj", "sk-svcacct", "sk-admin", "gsk", "xai", "AIza", "r8", "hf", "pplx", "tgp_v1", "fw", "sk_live", "rk_live", "AKIA", "ghp", "gho", "ghs", "github_pat", "postgresql", "postgres", "mysql", "mongodb+srv", "mongodb", "redis", "sk"];
const CODE_EXT = /\.(js|mjs|cjs|jsx|ts|tsx|py|go|rb|java|kt|swift|php|rs|cs|json|ya?ml|toml|ipynb|sh|vue|svelte)$/i;
const PREFIX_RE = /^(sk-ant-(?:api|admin)\d{2}|sk-or-v1|sk-proj|sk-svcacct|sk-admin|gsk|xai|AIza|r8|hf|pplx|tgp_v1|fw|sk_live|rk_live|AKIA|ghp|gho|ghs|github_pat|postgresql|postgres|mysql|mongodb\+srv|mongodb|redis|sk)/;
export const PROVIDERS: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", gemini: "Google Gemini", openrouter: "OpenRouter", groq: "Groq", xai: "xAI", replicate: "Replicate", huggingface: "Hugging Face", perplexity: "Perplexity", together: "Together", fireworks: "Fireworks", elevenlabs: "ElevenLabs", fal: "fal", deepseek: "DeepSeek", mistral: "Mistral", cohere: "Cohere", higgsfield: "Higgsfield", runway: "Runway", stability: "Stability", supabase: "Supabase service role", stripe: "Stripe", aws: "AWS", github: "GitHub", database: "Database URL", other: "Other" };

export function nameRule(name: string | null): string | null {
  if (!name) return null;
  const u = name.toUpperCase();
  for (const [re, p] of NAME_RULES) if (re.test(u)) return p;
  return null;
}
function lineAt(text: string, idx: number) {
  const start = text.lastIndexOf("\n", idx - 1) + 1;
  let end = text.indexOf("\n", idx); if (end < 0) end = text.length;
  return { line: text.slice(start, end), col: idx - start, lineNo: text.slice(0, start).split("\n").length };
}
const ENV_RE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
export function readName(line: string, col: number): { name: string | null; envStyle: boolean } {
  const env = line.match(ENV_RE);
  if (env && line.indexOf("=") < col) return { name: env[1], envStyle: true };
  const m = line.slice(0, col).match(/["']?([A-Za-z_$][A-Za-z0-9_$]*)["']?\s*[:=]\s*["'`]?\s*$/);
  if (m) return { name: /^(export|const|let|var)$/.test(m[1]) ? null : m[1], envStyle: false };
  return { name: null, envStyle: false };
}
function looksLikeCode(line: string, col: number, len: number) {
  const quoted = /["'`]/.test(line[col - 1] || "") && /["'`]/.test(line[col + len] || "");
  return quoted && /[();]|=>|\b(new|const|let|var|import|return|def|function)\b/.test(line);
}

export async function scanText(text: string, source: string, hash: (v: string) => Promise<string>): Promise<Finding[]> {
  const claimed: [number, number][] = [];
  const raw: { value: string | null; idx: number; provider: string; generic: boolean; byName: boolean }[] = [];
  const overlaps = (a: number, b: number) => claimed.some(([s, e]) => a < e && b > s);
  for (const d of DETECTORS) {
    d.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = d.pattern.exec(text))) {
      const s = m.index, e = s + m[0].length;
      if (overlaps(s, e)) continue;
      claimed.push([s, e]); raw.push({ value: m[0], idx: s, provider: d.provider, generic: !!d.generic, byName: false });
    }
  }
  const lineRe = /^[ \t]*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*[=:]\s*["']?([^\s"'#]+)["']?/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text))) {
    const [, name, val] = m;
    if (!/KEY|TOKEN|SECRET/i.test(name) || val.length < 16) continue;
    const p = nameRule(name); if (!p) continue;
    const s = m.index + m[0].lastIndexOf(val), e = s + val.length;
    if (overlaps(s, e)) continue;
    claimed.push([s, e]); raw.push({ value: val, idx: s, provider: p, generic: false, byName: true });
  }
  const out = new Map<string, Finding>();
  for (const r of raw) {
    const value = r.value!;
    if (PLACEHOLDER.test(value)) continue;
    const { line, col, lineNo } = lineAt(text, r.idx);
    const { name, envStyle } = readName(line, col);
    const nr = nameRule(name);
    const provider = nr && (r.generic || r.byName) ? nr : r.provider;
    const isPublic = !!name && PUBLIC_PREFIX.test(name);
    const hard = CODE_EXT.test(source || "") || (!envStyle && looksLikeCode(line, col, value.length));
    const fingerprint = await hash(value);
    const prefix = r.byName ? null : (value.match(PREFIX_RE)?.[1] ?? null);
    const last4 = value.slice(-4);
    r.value = null; // drop the raw value
    const loc: Location = { source: source || "pasted", variable: name, line: lineNo, public: isPublic, hardcoded: hard };
    const f = out.get(fingerprint);
    if (f) f.locations.push(loc);
    else out.set(fingerprint, { provider, isAI: !NON_AI.has(provider), fingerprint, prefix, last4, locations: [loc], public: false, hardcoded: false });
  }
  return [...out.values()].map((f) => ({ ...f, public: f.locations.some((l) => l.public), hardcoded: f.locations.some((l) => l.hardcoded) }));
}

/** True when a string looks like a live secret. The server rejects any submitted field that does, as a second line of defence. */
export function containsSecret(s: string): boolean {
  return DETECTORS.some((d) => { d.pattern.lastIndex = 0; const hit = d.pattern.exec(s); return !!hit && !PLACEHOLDER.test(hit[0]); });
}

/** Scanner-only exposure score (5.3, no rotation or spend data). */
export function exposureScore(f: { public: boolean; hardcoded: boolean }): number {
  if (f.public && f.hardcoded) return 50;
  return f.public ? 40 : f.hardcoded ? 30 : 0;
}
export function overallScore(findings: { public: boolean; hardcoded: boolean }[]) {
  const s = findings.map(exposureScore).sort((a, b) => b - a);
  if (!s.length) return 0;
  return Math.min(100, Math.round(s[0] + 0.25 * s.slice(1).reduce((a, b) => a + b, 0)));
}
export const levelOf = (score: number) => (score >= 60 ? "Critical" : score >= 30 ? "Elevated" : "Healthy");
