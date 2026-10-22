// Rotation playbook (master brief 5.5), host notes and provider tips.
export const PLAYBOOK = [
  { id: "create", title: "Create a new key at the provider", detail: "Name it <label>-<YYYYMMDD> so you can tell it apart." },
  { id: "unprefix", title: "Move it server-side", detail: "Rename the variable without the public prefix and call the provider from a server route or edge function.", onlyPublic: true },
  { id: "update", title: "Update the variable on every host", detail: "Every place the key lives, listed below." },
  { id: "redeploy", title: "Redeploy every service that reads it", detail: "" },
  { id: "verify", title: "Send one real request through production", detail: "Confirm it succeeds with the new key." },
  { id: "revoke", title: "Revoke the old key", detail: "The overlap should last minutes, not days." },
  { id: "cap", title: "Set a spend limit at the provider", detail: "", onlyNoCap: true },
] as const;
export type StepId = (typeof PLAYBOOK)[number]["id"];

export function stepsFor(k: { public: boolean; cap: string; isAI: boolean }) {
  return PLAYBOOK.filter((s) => (!("onlyPublic" in s) || k.public) && (!("onlyNoCap" in s) || (k.cap !== "verified" && k.cap !== "declared" && k.isAI)));
}

export const HOSTS: Record<string, { label: string; note: string }> = {
  vercel: { label: "Vercel", note: "Project → Settings → Environment Variables. Production and Preview are separate; update both." },
  railway: { label: "Railway", note: "Service → Variables, then deploy the staged change." },
  render: { label: "Render", note: "Service → Environment, then save and redeploy." },
  fly: { label: "Fly.io", note: "fly secrets set NAME=value (redeploys the app)." },
  netlify: { label: "Netlify", note: "Site configuration → Environment variables, then trigger a deploy." },
  supabase: { label: "Supabase", note: "Edge Functions → Secrets." },
  cloudflare: { label: "Cloudflare", note: "Workers → Settings → Variables and Secrets, or wrangler secret put." },
  github: { label: "GitHub", note: "Remove from code, move to an env var or Actions secret. Git history keeps the old value, so treat it as leaked." },
  local: { label: "Local", note: ".env file. Confirm .env is in .gitignore." },
  other: { label: "Other", note: "Update it wherever this service reads its configuration." },
};

export const PROVIDER_TIPS: Record<string, string> = {
  openai: "Use project keys (sk-proj-) with restricted permissions, one per service. Budgets: Settings → Limits.",
  anthropic: "One workspace per app so spend can be capped separately.",
  gemini: "Restrict the key to the Generative Language API in Google Cloud → Credentials.",
  openrouter: "Give every key its own credit limit.",
  fal: "Never call from the browser with a raw key; proxy through your server.",
  replicate: "Tokens can run any public model on your account; set a billing limit.",
  huggingface: "Use fine-grained tokens.",
  higgsfield: "Credits are the spend; watch daily burn, keep keys server-side.",
  runway: "Credits are the spend; watch daily burn, keep keys server-side.",
  supabase: "The service role key bypasses RLS; never let it reach the browser.",
  stripe: "Prefer restricted keys (rk_live_).",
  aws: "Deactivate the old key, watch for errors for a day, then delete it.",
};

export const ROTATION_CHOICES = [1, 7, 14, 30, 60, 90];
