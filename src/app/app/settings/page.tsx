"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { OrganizationProfile, useOrganization } from "@clerk/nextjs";
import { api, ApiError, copyText, ErrorNote, useApi, useToast } from "@/components/ui";
import { ROTATION_CHOICES } from "@/lib/core/playbook";
import LiveCheckToggle from "@/components/LiveCheckToggle";
import DeletePanel from "@/components/DeletePanel";
import AgentsPanel from "@/components/AgentsPanel";
import AuditPanel from "@/components/AuditPanel";

interface S { leakCheck: boolean; name: string; timezone: string; aiRotationDays: number; otherRotationDays: number; spikeSensitivity: number; alertEmail: string | null; slackSet: boolean; ingestTokenSet: boolean; plan: "free" | "startup" | "growth"; planUntil: string | null; cancellable: boolean; isAdmin: boolean }
const clerk = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

function Members() {
  const { organization } = useOrganization();
  if (!organization) return <p className="muted">This is your personal workspace. To invite teammates, create a team with the workspace switcher at the top left, then invite them here.</p>;
  return <OrganizationProfile routing="hash" />;
}

function SettingsInner() {
  const toast = useToast();
  const q = useSearchParams();
  const { data, error, reload } = useApi<S>("/api/settings");
  const [form, setForm] = useState<Partial<S> & { slackWebhook?: string }>({});
  const [err, setErr] = useState<ApiError | string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [cancelAsk, setCancelAsk] = useState(false);
  useEffect(() => { if (data) setForm({ name: data.name, timezone: data.timezone, aiRotationDays: data.aiRotationDays, otherRotationDays: data.otherRotationDays, alertEmail: data.alertEmail ?? "" }); }, [data]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const admin = data.isAdmin;
  const set = (k: string, v: unknown) => setForm({ ...form, [k]: v });

  async function save(body: Record<string, unknown>, msg = "Saved.") {
    setErr(null);
    try { await api("/api/settings", { method: "PUT", body }); toast(msg); await reload(); } catch (e) { setErr(e as ApiError); }
  }
  async function run(path: string, msg?: string) {
    setErr(null);
    try { const r = await api<{ url?: string; token?: string }>(path, { body: {} }); if (r.url) location.href = r.url; if (r.token) setToken(r.token); if (msg) toast(msg); await reload(); } catch (e) { setErr(e as ApiError); }
  }
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [data.timezone];
  const origin = typeof location === "undefined" ? "" : location.origin;

  return (
    <>
      <div className="head"><div><h1>Settings</h1><p>{admin ? "Workspace, alerts, plan and team." : "Only workspace admins can change these."}</p></div></div>
      {q.get("paid") && data.plan === "free" && <div className="notice info">Payment received. Your plan switches on as soon as Whop confirms it, usually within a minute. Refresh to check.</div>}
      {q.get("paid") && data.plan === "startup" && <div className="notice ok">You're on the Startup plan. Thank you.</div>}
      <ErrorNote error={err} />

      <section className="panel" id="workspace">
        <div className="panel-h"><h2>Workspace</h2></div>
        <div className="pad" style={{ display: "grid", gap: 12 }}>
          <div className="fields">
            <label className="field"><span>Name</span><input value={form.name ?? ""} maxLength={80} disabled={!admin} onChange={(e) => set("name", e.target.value)} /></label>
            <label className="field"><span>Time zone (for the Monday digest)</span><select value={form.timezone} disabled={!admin} onChange={(e) => set("timezone", e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</select></label>
            <label className="field"><span>Default policy, AI keys</span><select value={form.aiRotationDays} disabled={!admin} onChange={(e) => set("aiRotationDays", Number(e.target.value))}>{ROTATION_CHOICES.map((d) => <option key={d} value={d}>Every {d} day{d === 1 ? "" : "s"}</option>)}</select></label>
            <label className="field"><span>Default policy, other secrets</span><select value={form.otherRotationDays} disabled={!admin} onChange={(e) => set("otherRotationDays", Number(e.target.value))}>{ROTATION_CHOICES.map((d) => <option key={d} value={d}>Every {d} day{d === 1 ? "" : "s"}</option>)}</select></label>
          </div>
          <div><button className="primary" disabled={!admin} onClick={() => save({ name: form.name, timezone: form.timezone, aiRotationDays: form.aiRotationDays, otherRotationDays: form.otherRotationDays })}>Save workspace</button></div>
          <p className="muted" style={{ fontSize: 16.5 }}>New keys get these policies. Existing keys keep theirs.</p>
        </div>
      </section>

      <section className="panel" id="alerts">
        <div className="panel-h"><h2>Alerts</h2></div>
        <div className="pad" style={{ display: "grid", gap: 14 }}>
          <label className="field"><span>Email for rotation reminders and alerts</span><div className="row-btns" style={{ flexWrap: "nowrap" }}><input type="email" value={form.alertEmail ?? ""} disabled={!admin} onChange={(e) => set("alertEmail", e.target.value)} placeholder="security@company.com" /><button disabled={!admin} onClick={() => save({ alertEmail: form.alertEmail })}>Save</button></div></label>
          <label className="field"><span>Slack incoming webhook {data.slackSet ? "(connected; paste a new one to replace it)" : ""} · Startup plan</span>
            <div className="row-btns" style={{ flexWrap: "nowrap" }}><input type="password" autoComplete="off" value={form.slackWebhook ?? ""} disabled={!admin} onChange={(e) => set("slackWebhook", e.target.value)} placeholder="https://hooks.slack.com/services/…" /><button disabled={!admin || !form.slackWebhook} onClick={async () => { await save({ slackWebhook: form.slackWebhook }, "Slack connected."); set("slackWebhook", ""); }}>Save</button></div></label>
          {data.slackSet && <div className="row-btns"><button className="small" onClick={() => run("/api/settings/slack-test", "Test message sent.")}>Send a test message</button>{admin && <button className="small danger" onClick={() => save({ slackWebhook: "" }, "Slack disconnected.")}>Disconnect Slack</button>}</div>}
          <label className="check"><input type="checkbox" checked={data.leakCheck} disabled={!admin} onChange={(e) => save({ leakCheck: e.target.checked }, e.target.checked ? "Known-leak check on." : "Known-leak check off.")} /><span><b>Check new keys against keys other KeyShift customers reported as leaked.</b> <span className="muted">Uses only a one-way hash of each key. A match opens an incident. "Not found" never means a key is safe; the list only covers exposures we know about.</span></span></label>
          <p className="muted" style={{ fontSize: 16.5 }}>Instant alerts for new spend spikes and exposures, rotation reminders when a key is due, and a digest every Monday. Slack first; email if Slack isn't set.</p>
        </div>
      </section>

      <section className="panel" id="live-check"><div className="panel-h"><h2>Live key check</h2></div><div className="pad"><LiveCheckToggle /></div></section>

      <AgentsPanel />

      <section className="panel" id="runner">
        <div className="panel-h"><h2>Spend runner</h2><span className="label">Startup plan</span></div>
        <div className="pad" style={{ display: "grid", gap: 12 }}>
          <p className="muted">A small job in <b>your</b> GitHub Actions reads each key's daily cost from OpenAI and Anthropic with your own admin key and sends KeyShift only the dollar amounts and the last 4 characters of each key. Your admin key never reaches us.</p>
          {token ? (
            <><div className="notice info"><span>Copy this ingest token now. It won't be shown again.</span><button className="small" onClick={async () => toast((await copyText(token)) ? "Copied." : "Select and copy it.")}>Copy</button></div><div className="code-block">{token}</div></>
          ) : <div><button disabled={!admin} onClick={() => run("/api/settings/token")}>{data.ingestTokenSet ? "Make a new token (the old one stops working)" : "Make an ingest token"}</button></div>}
          <ol className="muted" style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6, fontSize: 17.5 }}>
            <li>In your repo: Settings → Secrets and variables → Actions. Add <span className="mono">KEYSHIFT_TOKEN</span> (the token above) and <span className="mono">OPENAI_ADMIN_KEY</span> and/or <span className="mono">ANTHROPIC_ADMIN_KEY</span>.</li>
            <li>Add the file <span className="mono">.github/workflows/keyshift-spend.yml</span> below.</li>
            <li>Cost is matched to your tracked keys by provider and last 4 characters. Spend from a key you don't track yet is listed in the job's log.</li>
          </ol>
          <div className="code-block">{`name: keyshift-spend
on:
  schedule: [{ cron: "15 6 * * *" }]
  workflow_dispatch:
jobs:
  spend:
    runs-on: ubuntu-latest
    steps:
      - run: curl -fsSL ${origin}/runner.mjs -o runner.mjs && node runner.mjs
        env:
          KEYSHIFT_URL: ${origin}
          KEYSHIFT_TOKEN: \${{ secrets.KEYSHIFT_TOKEN }}
          OPENAI_ADMIN_KEY: \${{ secrets.OPENAI_ADMIN_KEY }}
          ANTHROPIC_ADMIN_KEY: \${{ secrets.ANTHROPIC_ADMIN_KEY }}`}</div>
        </div>
      </section>

      <section className="panel" id="plan">
        <div className="panel-h"><h2>Plan</h2><span className={`pill ${data.plan !== "free" ? "ok" : "plain"}`}>{data.plan === "growth" ? "Growth" : data.plan === "startup" ? "Startup" : "Free"}</span></div>
        <div className="pad" style={{ display: "grid", gap: 12 }}>
          {data.plan !== "free" ? (
            <>
              <p>{data.plan === "growth" ? "Growth, $49/month. Everything in Startup, plus the tamper-evident audit log and evidence export." : "Startup, $19/month. Unlimited keys, spend alerts in Slack, incident mode, the spend runner."}{data.planUntil ? ` Paid through ${new Date(data.planUntil).toLocaleDateString()}.` : ""}</p>
              {data.plan === "startup" && admin && <div><button className="small" onClick={() => api<{ url: string }>("/api/billing/checkout", { body: { plan: "growth" } }).then((r) => (location.href = r.url)).catch((e) => setErr(e))}>Upgrade to Growth</button></div>}
              {data.cancellable && admin && (cancelAsk ? <div className="row-btns"><button className="danger" onClick={() => { setCancelAsk(false); run("/api/billing/cancel", "Cancelled. You keep Startup until the end of the paid month."); }}>Yes, cancel at the end of the month</button><button onClick={() => setCancelAsk(false)}>Keep my plan</button></div> : <div><button className="small" onClick={() => setCancelAsk(true)}>Cancel plan</button></div>)}
            </>
          ) : (
            <>
              <p><b>Free:</b> 3 keys per scan, up to 3 tracked keys, rotation reminders by email.</p>
              <p><b>Startup, $19/month:</b> unlimited keys and hosts, spend tracking and spike alerts in Slack, incident mode, the spend runner, the Monday digest.</p>
              <p><b>Growth, $49/month:</b> everything in Startup, plus a tamper-evident audit log and evidence export (PDF and CSV) for security questionnaires.</p>
              <div className="row-btns"><button className="primary" disabled={!admin} onClick={() => run("/api/billing/checkout")}>Upgrade to Startup</button><button disabled={!admin} onClick={() => api<{ url: string }>("/api/billing/checkout", { body: { plan: "growth" } }).then((r) => (location.href = r.url)).catch((e) => setErr(e))}>Upgrade to Growth</button></div>
              {!admin && <p className="muted">Ask a workspace admin to upgrade.</p>}
            </>
          )}
        </div>
      </section>

      <AuditPanel plan={data.plan} />
      {clerk && <section className="panel" id="team"><div className="panel-h"><h2>Team</h2></div><div className="pad"><Members /></div></section>}
      {admin && <DeletePanel />}
    </>
  );
}
export default function Settings() { return <Suspense><SettingsInner /></Suspense>; }
