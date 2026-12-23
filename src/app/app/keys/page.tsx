"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useApi, ErrorNote, RiskPill, Sparkline, fmtUsd, masked } from "@/components/ui";
import type { KeyView } from "@/lib/types";
import { KeyGlyph } from "@/components/KeyArt";
import { HOSTS } from "@/lib/core/playbook";

type Filter = "ai" | "attention" | "other" | "all";

function rotation(k: KeyView) {
  if (k.live === "dead") return <span className="muted">not needed</span>;
  if (k.risk.dueInDays === null) return <span className="pill warn">no date</span>;
  if (k.risk.dueInDays < 0) return <span className="pill crit">{-k.risk.dueInDays}d overdue</span>;
  if (k.risk.dueInDays <= 1) return <span className="pill warn">due {k.risk.dueInDays === 0 ? "today" : "tomorrow"}</span>;
  return <span className="pill plain">in {k.risk.dueInDays}d</span>;
}

export default function Keys() {
  const router = useRouter();
  const { data, error } = useApi<{ keys: KeyView[] }>("/api/keys", true);
  const [filter, setFilter] = useState<Filter>("ai");
  const [showHealthy, setShowHealthy] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const keys = data.keys.filter((k) => filter === "all" || (filter === "ai" ? k.isAI : filter === "other" ? !k.isAI : k.risk.score >= 30)).filter((k) => showHealthy || filter === "attention" || k.risk.level !== "Healthy");
  const hidden = data.keys.filter((k) => (filter === "all" || (filter === "ai" ? k.isAI : !k.isAI)) && k.risk.level === "Healthy").length;
  return (
    <>
      <div className="head"><div><h1>Keys</h1><p>{data.keys.length} tracked by fingerprint. Values are never stored.</p></div><div className="row-btns"><Link className="btn" href="/app/keys/radius">Blast radius map</Link><Link className="btn primary" href="/app/scan">Add keys</Link></div></div>
      <div className="row-btns" style={{ justifyContent: "space-between" }}>
        <div className="tabsel" role="group" aria-label="Filter">
          {([["ai", "AI keys"], ["attention", "Needs attention"], ["other", "Other secrets"], ["all", "All"]] as [Filter, string][]).map(([f, l]) => <button key={f} className="small" aria-pressed={filter === f} onClick={() => setFilter(f)}>{l}</button>)}
        </div>
        {filter !== "attention" && <label className="check"><input type="checkbox" checked={showHealthy} onChange={(e) => setShowHealthy(e.target.checked)} />Show healthy keys{!showHealthy && hidden ? ` (${hidden} hidden)` : ""}</label>}
      </div>
      <section className="tbl">
        {keys.length ? (
          <table className="keys">
            <thead><tr><th>Key</th><th>Lives on</th><th>Rotation</th><th>30-day spend</th><th>Trend</th><th style={{ textAlign: "right" }}>Risk</th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className={`link ${k.risk.level === "Critical" || k.public || k.publicRepo ? "is-hot" : ""}`} onClick={() => router.push(`/app/keys/${k.id}`)}>
                  <td><KeyGlyph seed={k.fingerprint} /><div><Link href={`/app/keys/${k.id}`} className="iname" style={{ textDecoration: "none" }}>{k.label}</Link><div className="imeta"><span>{k.providerName}</span><span className="mono">{masked(k)}</span></div></div></td>
                  <td>{k.hosts.map((h) => HOSTS[h]?.label ?? h).join(", ")}{k.public && <> <span className="pill crit">browser</span></>}{k.live === "live" && (k.public || k.committed || k.hardcoded) && <> <span className="pill crit">still works</span></>}{k.live === "dead" && <> <span className="pill">no longer works</span></>}{k.openIncidents > 0 && <> <span className="pill crit">incident</span></>}{k.publicRepo ? <> <span className="pill crit">public repo</span></> : k.committed ? <> <span className="pill warn">in git</span></> : k.hardcoded && <> <span className="pill warn">code</span></>}</td>
                  <td>{rotation(k)}</td>
                  <td className="num">{k.isAI ? (k.spendAsOf ? fmtUsd(k.spend30) : <span className="muted">no data</span>) : <span className="muted">not an AI key</span>}</td>
                  <td className="trend">{k.isAI ? <Sparkline series={k.series} spike={k.activeSpike} /> : null}</td>
                  <td style={{ textAlign: "right" }}><RiskPill level={k.risk.level} score={k.risk.score} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="empty">{data.keys.length ? "Nothing in this view. Every key here is healthy." : <>No keys yet. <Link className="btn primary" href="/app/scan">Scan a file</Link></>}</div>}
      </section>
    </>
  );
}
