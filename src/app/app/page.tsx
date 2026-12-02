"use client";
import Link from "next/link";
import { useApi, ErrorNote, RiskPill, Sparkline, fmtUsd, masked } from "@/components/ui";
import type { KeyView, Me } from "@/lib/types";
import { HOSTS } from "@/lib/core/playbook";
import { itemsFor } from "@/lib/core/items";
import { digestText } from "@/lib/core/messages";
import { worstCase, worstCaseText } from "@/lib/core/caps";
import { Area, Donut, HBars, Ring, StackBar, levelColor } from "@/components/charts";

export default function Overview() {
  const { data, error } = useApi<{ keys: KeyView[] }>("/api/keys");
  const me = useApi<Me>("/api/me").data;
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const keys = data.keys;
  if (!keys.length) return (
    <>
      <div className="head"><div><h1>Overview</h1><p>Start by scanning a .env file. Only fingerprints are saved.</p></div></div>
      <div className="panel empty"><h2>No keys tracked yet</h2><p>Paste an .env, a config file or code. The scan runs in your browser and nothing but fingerprints is saved.</p><Link className="btn primary" href="/app/scan">Scan your first file</Link></div>
    </>
  );
  const overdue = keys.filter((k) => k.risk.dueInDays === null || k.risk.dueInDays < 0).length;
  const exposed = keys.filter((k) => k.public || k.hardcoded).length;
  const spikes = keys.filter((k) => k.activeSpike).length;
  const spend = keys.filter((k) => k.isAI).reduce((a, k) => a + k.spend30, 0);
  const attention = keys.filter((k) => k.risk.score >= 30);
  const byHost = new Map<string, KeyView[]>();
  keys.forEach((k) => k.hosts.forEach((h) => byHost.set(h, [...(byHost.get(h) ?? []), k])));
  const wc = worstCase(keys.map((k) => ({ isAI: k.isAI, cap: k.cap, capUsd: k.capUsd, capPeriod: k.capPeriod })));
  const digest = digestText({ date: new Date(), toRotate: overdue, spikes, exposed, items: itemsFor(keys), appUrl: typeof location === "undefined" ? "" : location.origin });
  const avg = Math.round(keys.reduce((a, k) => a + k.risk.score, 0) / keys.length);
  const avgLevel = avg >= 60 ? "Critical" : avg >= 30 ? "Elevated" : "Healthy";
  const levels = [
    { label: "Healthy", value: keys.filter((k) => k.risk.level === "Healthy").length, color: "var(--ok)" },
    { label: "Elevated", value: keys.filter((k) => k.risk.level === "Elevated").length, color: "var(--warn)" },
    { label: "Critical", value: keys.filter((k) => k.risk.level === "Critical").length, color: "var(--crit)" },
  ];
  const byProvider = new Map<string, number>();
  keys.forEach((k) => byProvider.set(k.providerName, (byProvider.get(k.providerName) ?? 0) + 1));
  const providerRows = [...byProvider.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value }));
  const days: string[] = [];
  for (let d = 29; d >= 0; d--) days.push(new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10));
  const perDay = new Map(days.map((d) => [d, 0]));
  keys.filter((k) => k.isAI).forEach((k) => k.series.forEach((p) => { if (perDay.has(p.day)) perDay.set(p.day, (perDay.get(p.day) ?? 0) + p.usd); }));
  const trend = days.map((d) => perDay.get(d) ?? 0);
  const soon = keys.filter((k) => k.risk.dueInDays !== null && k.risk.dueInDays >= 0 && k.risk.dueInDays <= 7).length;
  const ok = keys.length - overdue - soon;

  return (
    <>
      <div className="head">
        <div><h1>Overview</h1><p>{me?.workspace}{me?.plan === "free" ? ` · Free plan, ${me.keys} of ${me.keyLimit} keys` : " · Startup plan"}</p></div>
        <div className="row-btns"><Link className="btn" href="/app/scan">Scan</Link><Link className="btn primary" href="/app/keys">All keys</Link></div>
      </div>
      {me && me.openIncidents > 0 && <div className="notice err"><span><b>{me.openIncidents} open incident{me.openIncidents === 1 ? "" : "s"}.</b> Keys in the blast radius are waiting to be rotated.</span><Link className="btn primary small" href="/app/incident">Open the checklist</Link></div>}
      <section className="dash-hero">
        <Ring value={avg} color={levelColor(avgLevel)} label={avg} sub={avgLevel} />
        <div>
          <span className="eyebrow">Worst-case loss if every AI key leaked</span>
          <div className="big">{worstCaseText(wc)}</div>
          <p>A cap at the provider is the only control that limits loss once a key leaks. Set or declare one on each key.</p>
        </div>
        <svg className="hills" viewBox="0 0 800 68" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 40 C140 6 280 10 420 34 C560 58 680 18 800 30 L800 68 L0 68Z" style={{ fill: "var(--hill-a)" }} />
          <path d="M0 54 C160 30 320 34 480 50 C620 64 720 40 800 48 L800 68 L0 68Z" style={{ fill: "var(--hill-c)" }} />
        </svg>
      </section>
      <div className="stats">
        <div className="stat"><span className="label">Tracked</span><b>{keys.length}</b></div>
        <div className={`stat ${overdue ? "warn" : ""}`}><span className="label">To rotate</span><b>{overdue}</b></div>
        <div className={`stat ${exposed ? "crit" : ""}`}><span className="label">Exposed</span><b>{exposed}</b></div>
        <div className={`stat ${spikes ? "crit" : ""}`}><span className="label">Active spikes</span><b>{spikes}</b></div>
        <div className="stat"><span className="label">AI spend, 30 days</span><b>{fmtUsd(spend)}</b></div>
      </div>
      <div className="dash-cards">
        <section className="cc"><h3>Risk mix</h3><div className="sub">Keys by health</div><Donut parts={levels} total={keys.length} centre={keys.length} /></section>
        <section className="cc"><h3>Keys by provider</h3><div className="sub">Top providers in your inventory</div><HBars rows={providerRows} /></section>
        <section className="cc"><h3>AI spend, 30 days</h3><div className="sub">{fmtUsd(spend)} in total</div><Area points={trend} marker={spikes ? "var(--crit)" : "var(--ink)"} /></section>
        <section className="cc"><h3>Rotation</h3><div className="sub">What needs doing this week</div><StackBar parts={[{ label: "On schedule", value: Math.max(0, ok), color: "var(--ok)" }, { label: "Due in 7 days", value: soon, color: "var(--warn)" }, { label: "Overdue", value: overdue, color: "var(--crit)" }]} /></section>
      </div>
      <div className="grid2">
        <section className="panel">
          <div className="panel-h"><h2>Needs attention</h2><span className="label">{attention.length} of {keys.length}</span></div>
          <div className="list">
            {attention.length ? attention.slice(0, 12).map((k) => (
              <Link key={k.id} href={`/app/keys/${k.id}`} className="item">
                <span className={`sev ${k.risk.level}`} />
                <div style={{ minWidth: 0 }}><div className="iname">{k.label}</div><div className="imeta"><span>{k.providerName}</span><span className="mono">{masked(k)}</span><span>{k.risk.reasons[0]}</span></div></div>
                <div className="row-btns"><Sparkline series={k.series} spike={k.activeSpike} width={72} /><RiskPill level={k.risk.level} score={k.risk.score} /></div>
              </Link>
            )) : <div className="empty">Every key is healthy. Nice.</div>}
          </div>
        </section>
        <div style={{ display: "grid", gap: 16 }}>
          <section className="panel">
            <div className="panel-h"><h2>Blast radius by host</h2></div>
            <div className="list">
              {[...byHost.entries()].sort((a, b) => b[1].length - a[1].length).map(([h, ks]) => (
                <div key={h} className="item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                  <div><b>{HOSTS[h]?.label ?? h}</b><div className="imeta"><span>{ks.length} key{ks.length === 1 ? "" : "s"}</span><span>{ks.filter((k) => k.public || k.hardcoded).length} exposed</span></div></div>
                  <Link className="btn small" href={`/app/incident?host=${h}`}>Run breach drill</Link>
                </div>
              ))}
            </div>
          </section>
          <section className="panel">
            <div className="panel-h"><h2>Monday digest preview</h2><Link className="muted" style={{ fontSize: 13 }} href="/app/settings#alerts">Where it goes</Link></div>
            <div className="pad"><div className="code-block" style={{ whiteSpace: "pre-wrap" }}>{digest.replace(/\*/g, "").replace(/<[^|]+\|([^>]+)>/g, "$1")}</div></div>
          </section>
        </div>
      </div>
    </>
  );
}
