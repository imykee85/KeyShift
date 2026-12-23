"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError, copyText, ErrorNote, useApi, useToast } from "@/components/ui";
import { KeyGlyph } from "@/components/KeyArt";
import { BEYOND_KEYS, EVIDENCE_HELP, EVIDENCE_LABEL, SOURCE_KINDS, type Evidence, type SourceKind } from "@/lib/core/incident";

interface Row { keyId: string; fingerprint: string; label: string; provider: string; isAI: boolean; prefix: string | null; last4: string; evidence: Evidence; state: string; priority: number; revokedConfirmed: boolean; reason: string | null; contributed: boolean; otherHosts: string[]; exposed: boolean }
interface Inc { id: string; sourceKind: SourceKind; sourceName: string; version: string | null; runtimes: string[]; windowStart: string | null; windowEnd: string | null; statementUrl: string | null; verification: string; nextUpdate: string | null; cleanBuild: boolean; cleanOverride: boolean; needsCleanBuild: boolean; status: string; rows: Row[]; statusText: string; canClose: boolean }
const EV_CLS: Record<Evidence, string> = { abuse_signal: "crit", exposed: "crit", rotated_after: "warn", rotated_before: "ok", not_affected: "ok" };

export default function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const toast = useToast();
  const { data, error, setData } = useApi<{ incident: Inc }>(`/api/incidents/${id}`);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [next, setNext] = useState("");
  const [err, setErr] = useState<ApiError | string | null>(null);
  useEffect(() => { if (data) setNext(data.incident.nextUpdate ?? ""); }, [data]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const i = data.incident;
  const counted = i.rows.filter((r) => r.state !== "not_affected");
  const done = counted.filter((r) => r.state !== "to_rotate").length;
  const blocked = i.needsCleanBuild && !i.cleanBuild && !i.cleanOverride;
  const open = i.status === "open";

  async function send(body: Record<string, unknown>, msg?: string) {
    setErr(null);
    try { const r = await api<{ incident: Inc }>(`/api/incidents/${id}`, { method: "PATCH", body }); setData(r); setPick(new Set()); if (msg) toast(msg); } catch (e) { setErr(e as ApiError); }
  }
  const groups: [Evidence, string][] = [["abuse_signal", "Rotate first"], ["exposed", "Exposed"], ["rotated_after", "Rotated after the window"], ["not_affected", "Not affected"], ["rotated_before", "Rotated before the window"]];

  return (
    <>
      <div className="head">
        <div><Link href="/app/incident" className="muted" style={{ fontSize: 16.5 }}>← Incidents</Link>
          <h1 style={{ marginTop: 6 }}>{i.sourceName}</h1>
          <p>{SOURCE_KINDS.find((k) => k.id === i.sourceKind)?.label}{i.version ? ` ${i.version}` : ""} · window {i.windowStart ? i.windowStart.slice(0, 10) : "unknown"} to {i.windowEnd ? i.windowEnd.slice(0, 10) : i.windowStart ? "ongoing" : "unknown"}{i.runtimes.length ? ` · runs in ${i.runtimes.join(", ")}` : ""}</p></div>
        <div className="row-btns"><span className={`pill ${i.verification === "vendor_confirmed" ? "ok" : "warn"}`}>{i.verification === "vendor_confirmed" ? "Vendor-confirmed" : "Unverified report"}</span>{i.statementUrl && <a className="btn small" href={i.statementUrl} target="_blank" rel="noopener noreferrer">Vendor statement</a>}<span className={`pill ${open ? "crit" : "ok"}`}>{i.status}</span></div>
      </div>
      <ErrorNote error={err} />
      {i.needsCleanBuild && open && (
        <section className={`notice ${blocked ? "info" : "ok"}`} style={{ display: "grid", gap: 8 }}>
          <b>1. Rebuild clean, then rotate.</b><span>Pin or remove the bad version, rebuild from a clean base and redeploy. Rotating first sends the new keys straight back to the bad code.</span>
          <div className="row-btns"><label className="check"><input type="checkbox" checked={i.cleanBuild} onChange={(e) => send({ cleanBuild: e.target.checked })} />Clean build deployed</label><label className="check"><input type="checkbox" checked={i.cleanOverride} onChange={(e) => send({ cleanOverride: e.target.checked })} />I already did this</label></div>
        </section>
      )}
      <section className="panel">
        <div className="panel-h"><h2>{done} of {counted.length} done</h2>
          {open && <button className="primary small" disabled={!pick.size || blocked} onClick={() => send({ keys: [...pick].map((keyId) => ({ keyId, action: "rotate" })) }, `${pick.size} recorded as rotated today.`)}>Record ticked as rotated today</button>}</div>
        <div className="pad" style={{ paddingBottom: 0 }}><div className="bar"><i style={{ width: `${counted.length ? (done / counted.length) * 100 : 100}%` }} /></div></div>
        {groups.map(([ev, title]) => {
          const rows = i.rows.filter((r) => r.evidence === ev);
          if (!rows.length) return null;
          return (
            <div key={ev}>
              <div className="fhead pad" style={{ paddingBottom: 4 }}><span className="label">{title}</span><span className="muted" style={{ fontSize: 16.5 }}>{EVIDENCE_HELP[ev]}</span></div>
              <div className="list">{rows.map((r) => (
                <div key={r.keyId} className={`item check3 ${r.state === "to_rotate" && (r.evidence === "exposed" || r.evidence === "abuse_signal") ? "is-hot" : ""}`} style={{ alignItems: "start", cursor: "default" }}>
                  <input type="checkbox" style={{ marginTop: 8 }} disabled={!open || r.state !== "to_rotate" || blocked || r.evidence === "rotated_after"} checked={r.state === "rotated" || pick.has(r.keyId)} onChange={(e) => { const p = new Set(pick); if (e.target.checked) p.add(r.keyId); else p.delete(r.keyId); setPick(p); }} aria-label={`Rotate ${r.label}`} />
                  <KeyGlyph seed={r.fingerprint} />
                  <div style={{ minWidth: 0, display: "grid", gap: 6 }}>
                    <div><Link href={`/app/keys/${r.keyId}`} className="iname" style={{ textDecoration: "none" }}>{r.label}</Link>
                      <div className="imeta"><span>{r.provider}</span><span className="mono">{(r.prefix ?? "") + "…" + r.last4}</span>{r.otherHosts.length > 0 && <span className="pill warn">{i.sourceKind === "host" ? `also on ${r.otherHosts.join(", ")}: update there before revoking` : `lives on ${r.otherHosts.join(", ")}: update every one`}</span>}{r.exposed && <span className="pill crit">in browser or code</span>}</div></div>
                    {r.evidence === "rotated_after" && r.state === "to_rotate" && open && <label className="check"><input type="checkbox" onChange={() => send({ keys: [{ keyId: r.keyId, action: "confirm_revoked" }] }, "Old key confirmed revoked.")} />Confirm the old key was revoked at the provider</label>}
                    {r.state === "to_rotate" && open && <div className="row-btns" style={{ flexWrap: "nowrap" }}><input value={reasons[r.keyId] ?? ""} onChange={(e) => setReasons({ ...reasons, [r.keyId]: e.target.value })} placeholder="Accept the risk: one-line reason" maxLength={200} style={{ fontSize: 16.5, padding: "7px 10px" }} /><button className="small" disabled={!reasons[r.keyId]?.trim()} onClick={() => send({ keys: [{ keyId: r.keyId, action: "accept", reason: reasons[r.keyId] }] }, "Recorded as accepted risk.")}>Accept</button></div>}
                    {r.state === "accepted_risk" && <span className="muted" style={{ fontSize: 16.5 }}>Accepted: {r.reason} {open && <button className="small" onClick={() => send({ keys: [{ keyId: r.keyId, action: "reopen" }] })}>Undo</button>}</span>}
                    {(r.evidence === "exposed" || r.evidence === "abuse_signal") && <label className="check" style={{ fontSize: 16.5 }}><input type="checkbox" checked={r.contributed} onChange={(e) => send({ keys: [{ keyId: r.keyId, action: e.target.checked ? "contribute" : "withdraw" }] }, e.target.checked ? "Its hash was added to the known-leak list." : "Withdrawn.")} /><span className="muted">Add this exposed value's hash to KeyShift's known-leak list (only a one-way hash; you can withdraw it)</span></label>}
                  </div>
                  <div className="row-btns" style={{ justifyContent: "flex-end" }}><span className={`pill ${EV_CLS[r.evidence]}`}>{EVIDENCE_LABEL[r.evidence]}</span>{r.state === "rotated" && <span className="pill ok">rotated</span>}<Link className="btn small" href={`/app/keys/${r.keyId}`}>Playbook</Link></div>
                </div>
              ))}</div>
            </div>
          );
        })}
      </section>
      <div className="grid2">
        <section className="panel">
          <div className="panel-h"><h2>Status update</h2><button className="small" onClick={async () => toast((await copyText(data.incident.statusText)) ? "Copied." : "Copy blocked. Select the text instead.")}>Copy</button></div>
          <div className="pad" style={{ display: "grid", gap: 10 }}>
            <div className="code-block" style={{ whiteSpace: "pre-wrap" }}>{i.statusText}</div>
            <div className="row-btns" style={{ flexWrap: "nowrap" }}><input value={next} onChange={(e) => setNext(e.target.value)} placeholder="Next update, e.g. 16:00 UTC" maxLength={120} aria-label="Next update" /><button className="small" onClick={() => send({ nextUpdate: next }, "Saved.")}>Save</button></div>
            <p className="muted" style={{ fontSize: 16.5 }}>Built only from what you entered. It never names a cause.</p>
          </div>
        </section>
        <section className="panel">
          <div className="panel-h"><h2>Beyond the keys</h2></div>
          <ul className="pad muted" style={{ margin: 0, paddingLeft: 34, display: "grid", gap: 6, fontSize: 17.5 }}>{BEYOND_KEYS[i.sourceKind].map((t) => <li key={t}>{t}</li>)}</ul>
          <div className="pad" style={{ borderTop: "1px solid var(--line)" }}>
            {open ? <button className="primary" disabled={!i.canClose} onClick={() => send({ close: true }, "Incident closed.")}>Close incident</button> : <button onClick={() => send({ reopen: true })}>Reopen</button>}
            {open && !i.canClose && <p className="muted" style={{ fontSize: 16.5, marginTop: 8 }}>Closes once every key is rotated, not affected, or accepted as a risk with a reason.</p>}
          </div>
        </section>
      </div>
    </>
  );
}
