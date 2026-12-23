// Slack incoming webhooks and email (Resend). Only hooks.slack.com addresses are accepted, so a webhook setting can't point the server elsewhere.
export function validSlackWebhook(url: string) {
  try { const u = new URL(url); return u.protocol === "https:" && u.hostname === "hooks.slack.com" && u.pathname.startsWith("/services/"); }
  catch { return false; }
}
export async function sendSlack(url: string, text: string): Promise<boolean> {
  if (!validSlackWebhook(url)) return false;
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), redirect: "error", signal: AbortSignal.timeout(8000) });
    return r.ok;
  } catch { return false; }
}
export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM || "KeyShift <alerts@usekeyshift.dev>";
  if (!key || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }), signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) console.error("email not sent: Resend answered", r.status);
    return r.ok;
  } catch { return false; }
}
