"use client";
import Link from "next/link";
import { useApi, ErrorNote, RiskPill, fmtUsd } from "@/components/ui";
import type { KeyView, Me } from "@/lib/types";
import { HOSTS } from "@/lib/core/playbook";
import { itemsFor } from "@/lib/core/items";
import { digestText } from "@/lib/core/messages";
import { worstCase, worstCaseText } from "@/lib/core/caps";
import { HBars, StackBar } from "@/components/charts";
import { KeyField, KeyGlyph } from "@/components/KeyArt";

export default function Overview() {
  const { data, error } = useApi<{ keys: KeyView[] }>("/api/keys", true);
  const me = useApi<Me>("/api/me").data;
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const keys = data.keys;
  if (!keys.length) return (
    <>
      <KeyField seed="keyshift" tail="none" hot={false}>
        <h1>No keys tracked yet.</h1><p>Paste an .env, a config file or code. The scan runs in your browser and only fingerprints are saved.</p>
        <div className="grow"><Link className="btn primary" href="/app/scan">Scan your first file</Link></div>
      </KeyField>
    </>
  );
  const overdue = keys.filter((k) => k.live !== "dead" && (k.risk.dueInDays === null || k.risk.dueInDays < 0)).length;
  const exposed = keys.filter((k) => k.public || k.hardcoded || k.committed).length;
  const spikes = keys.filter((k) => k.activeSpike).length;
  const spend = keys.filter((k) => k.isAI).reduce((a, k) => a + k.spend30, 0);
  const attention = keys.filter((k) => k.risk.score >= 30);
  const byHost = new Map<string, KeyView[]>();
  keys.forEach((k) => k.hosts.forEach((h) => byHost.set(h, [...(byHost.get(h) ?? []), k])));
  const wc = worstCase(keys.map((k) => ({ isAI: k.isAI, cap: k.cap, capUsd: k.capUsd, capPeriod: k.capPeriod })));
  const digest = digestText({ date: new Date(), toRotate: overdue, spikes, exposed, items: itemsFor(keys), appUrl: typeof location === "undefined" ? "" : location.origin });
  const levels = [
    { label: "Healthy", value: keys.filter((k) => k.risk.level === "Healthy").length, color: "var(--ink)" },
    { label: "Elevated", value: keys.filter((k) => k.risk.level === "Elevated").length, color: "var(--line2)" },
    { label: "Critical", value: keys.filter((k) => k.risk.level === "Critical").length, color: "var(--hot)" },
  ];
  const byProvider = new Map<string, number>();
  keys.forEach((k) => byProvider.set(k.providerName, (byProvider.get(k.providerName) ?? 0) + 1));
  const providerRows = [...byProvider.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value }));
  const days: string[] = [];
  for (let d = 29; d >= 0; d--) days.push(new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10));
  const perDay = new Map(days.map((d) => [d, 0]));
  keys.filter((k) => k.isAI).forEach((k) => k.series.forEach((p) => { if (perDay.has(p.day)) perDay.set(p.day, (perDay.get(p.day) ?? 0) + p.usd); }));
  const trend = days.map((d) => perDay.get(d) ?? 0);
  const worst = [...keys].sort((a, b) => b.risk.score - a.risk.score)[0];
  const inBrowser = keys.filter((k) => k.public).length;
  const inPublicRepo = keys.filter((k) => k.publicRepo).length, inGit = keys.filter((k) => k.committed).length;
  const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
  const hot = exposed > 0 || spikes > 0;
  const headline = inBrowser ? n(inBrowser, "key is readable by anyone who opens your site.", "keys are readable by anyone who opens your site.")
    : inPublicRepo ? n(inPublicRepo, "key is in a public GitHub repo.", "keys are in a public GitHub repo.")
    : inGit ? n(inGit, "key is readable in your git history.", "keys are readable in your git history.")
    : exposed ? n(exposed, "key is written into your code.", "keys are written into your code.")
    : spikes ? n(spikes, "key is spending far more than usual.", "keys are spending far more than usual.")
    : overdue ? n(overdue, "key is due for rotation.", "keys are due for rotation.") : "Every key is in good shape.";
  const queue = keys.filter((k) => k.live !== "dead").sort((a, b) => (a.risk.dueInDays ?? -1e6) - (b.risk.dueInDays ?? -1e6)).slice(0, 9);
  const plan = me?.plan === "free" ? `Free plan, ${me.keys} of ${me.keyLimit} keys` : me?.plan === "growth" ? "Growth plan" : me ? "Startup plan" : "";
  const peak = Math.max(...trend, 1);
  const usual = [...trend].sort((a, b) => a - b)[Math.floor(trend.length / 2)] || 0;

  return (
    <>
      <KeyField seed={worst.fingerprint} tail={worst.last4} hot={hot}>
        <h1>{headline}</h1>
        <div className="grow">
          <div><div className="iname">{worst.label}{worst.last4 ? ` …${worst.last4}` : ""}</div><p>{worst.risk.score >= 30 ? (worst.risk.reasons.find((r) => /still works|browser|repo|git|code|spik|spend jump/i.test(r)) ?? worst.risk.reasons[0]) : `${worst.providerName}. Nothing to fix right now.`}</p></div>
          <div className="row-btns"><Link className="btn primary" href={`/app/keys/${worst.id}`}>{worst.risk.score >= 30 ? "Fix this one first" : "Open this key"}</Link><Link className="btn" href="/app/scan">Scan</Link></div>
        </div>
      </KeyField>
      {me && me.openIncidents > 0 && <div className="notice info"><span><b>{me.openIncidents} open incident{me.openIncidents === 1 ? "" : "s"}.</b> Keys in the blast radius are waiting to be rotated.</span><Link className="btn primary small" href="/app/incident">Open the checklist</Link></div>}
      <div className="stats">
        <div className="stat"><span className="label">Tracked</span><b>{keys.length}</b></div>
        <div className={`stat ${exposed ? "crit" : ""}`}><span className="label">Exposed</span><b>{exposed}</b></div>
        <div className="stat"><span className="label">To rotate</span><b>{overdue}</b></div>
        <div className={`stat ${spikes ? "crit" : ""}`}><span className="label">Active spikes</span><b>{spikes}</b></div>
      </div>

      <section>
        <div className="head" style={{ marginBottom: 22 }}><h2 style={{ fontSize: 30 }}>Next to rotate</h2><Link className="btn small" href="/app/keys">All keys</Link></div>
        <div className="rail">{queue.map((k) => { const d = k.risk.dueInDays; return (
          <Link key={k.id} className={`hang ${d === null || d < 0 ? "is-hot" : ""}`} href={`/app/keys/${k.id}`}><i /><KeyGlyph seed={k.fingerprint} hang /><b>{k.label.split("_").map((w, i) => <span key={i}>{i > 0 && <>_<wbr /></>}{w}</span>)}</b><small className={d === null || d < 0 ? "crit" : d === 0 ? "warn" : ""}>{d === null ? "no date on record" : d < 0 ? `${-d} day${d === -1 ? "" : "s"} overdue` : d === 0 ? "due today" : `in ${d} day${d === 1 ? "" : "s"}`}</small></Link>); })}</div>
      </section>

      <div className="grid2">
        <section className="panel">
          <div className="panel-h"><h2>AI spend, 30 days</h2></div>
          <div className="big" style={{ margin: "4px 0 24px" }}>{keys.some((k) => k.spendAsOf) ? fmtUsd(spend) : "No data yet"}</div>
          {!keys.some((k) => k.spendAsOf) && <p className="muted">Spend comes from your own runner or a CSV. <Link href="/app/settings#runner">Set it up</Link></p>}
          <div className="days" role="img" aria-label={`Daily AI spend, highest day ${fmtUsd(peak)}`}>{trend.map((v, i) => <i key={days[i]} className={usual > 0 && v > usual * 2 && v - usual > 5 ? "hot" : ""} style={{ height: `${(v / peak) * 100}%` }} title={`${days[i]}: ${fmtUsd(v)}`} />)}</div>
          <div className="axis"><span>{days[0]}</span><span>Today</span></div>
        </section>
        <section className="panel">
          <div className="panel-h"><h2>If every AI key leaked today</h2></div>
          <div className="big" style={{ margin: "4px 0 18px", fontSize: "clamp(28px,2.9vw,42px)", lineHeight: 1.05, letterSpacing: "-.045em" }}>{worstCaseText(wc)}</div>
          <p className="muted">{wc.unbounded ? "A key with no cap can keep spending until your card is declined. Set one at the provider, then record it here." : "is the most you could lose, because every key has a cap at its provider."}</p>
          <div style={{ marginTop: 32 }}><h2 style={{ marginBottom: 14 }}>Health</h2><StackBar parts={levels} /></div>
        </section>
      </div>

      <div className="grid2">
        <section className="panel">
          <div className="panel-h"><h2>Needs attention</h2><span className="label">{attention.length} of {keys.length}</span></div>
          <div className="list">
            {attention.length ? attention.slice(0, 12).map((k) => (
              <Link key={k.id} href={`/app/keys/${k.id}`} className={`item ${k.risk.level === "Critical" || k.public || k.publicRepo ? "is-hot" : ""}`}>
                <KeyGlyph seed={k.fingerprint} />
                <div style={{ minWidth: 0 }}><div className="iname">{k.label}</div><div className="imeta"><span>{k.risk.reasons[0]}</span></div></div>
                <RiskPill level={k.risk.level} score={k.risk.score} />
              </Link>
            )) : <div className="empty">Every key is healthy.</div>}
          </div>
        </section>
        <div>
          <section className="panel">
            <div className="panel-h"><h2>Blast radius by host</h2></div>
            <div className="list">
              {[...byHost.entries()].sort((a, b) => b[1].length - a[1].length).map(([h, ks]) => (
                <div key={h} className="item two">
                  <div><b>{HOSTS[h]?.label ?? h}</b><div className="imeta"><span>{ks.length} key{ks.length === 1 ? "" : "s"}</span><span>{ks.filter((k) => k.public || k.hardcoded || k.committed).length} exposed</span></div></div>
                  <Link className="btn small" href={`/app/incident?host=${h}`}>Run breach drill</Link>
                </div>
              ))}
            </div>
          </section>
          {providerRows[0]?.value > 1 && <section className="panel"><div className="panel-h"><h2>Keys by provider</h2></div><HBars rows={providerRows} /></section>}
        </div>
      </div>
      <section className="panel">
        <div className="panel-h"><h2>Monday digest preview</h2><Link className="label" href="/app/settings#alerts">Where it goes</Link></div>
        <div className="code-block" style={{ whiteSpace: "pre-wrap" }}>{digest.replace(/\*/g, "").replace(/<[^|]+\|([^>]+)>/g, "$1")}</div>
      </section>
      <p className="muted">{[me?.workspace, plan].filter(Boolean).join(" · ")}</p>
    </>
  );
}
