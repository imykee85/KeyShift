"use client";
import { useState } from "react";
import { ApiError, ErrorNote, useApi } from "./ui";

interface A { chain: { ok: boolean; events: number; brokenAt: string | null }; events: { id: string; kind: string; actor: string | null; subject: Record<string, unknown>; at: string; hash: string }[] }

export default function AuditPanel({ plan }: { plan: string }) {
  const growth = plan === "growth";
  const { data, error } = useApi<A>(growth ? "/api/audit" : null);
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  return (
    <section className="panel" id="audit">
      <div className="panel-h"><h2>Audit log and evidence</h2><span className="label">Growth plan</span></div>
      <div className="pad" style={{ display: "grid", gap: 12 }}>
        {!growth ? <ErrorNote error={new ApiError(402, "The tamper-evident audit log and evidence export are part of the Growth plan.", "UPGRADE")} /> : (
          <>
            {error && <ErrorNote error={error} />}
            {data && <div className={`notice ${data.chain.ok ? "ok" : "err"}`}>{data.chain.ok ? `Chain intact: ${data.chain.events} events, each linked to the one before by its hash.` : `The chain is broken at event ${data.chain.brokenAt}. A stored event was changed.`}</div>}
            <div className="row-btns">
              <label className="field" style={{ width: 160 }}><span>From</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="field" style={{ width: 160 }}><span>To</span><input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} /></label>
              <a className="btn primary" style={{ alignSelf: "end" }} href={`/api/export?format=pdf&from=${from}&to=${to}`}>Download PDF</a>
              <a className="btn" style={{ alignSelf: "end" }} href={`/api/export?format=csv&from=${from}&to=${to}`}>Download CSV</a>
            </div>
            <p className="muted" style={{ fontSize: 13 }}>Evidence to support your own security questionnaires and audits: inventory with fingerprints, rotation history and policy adherence, caps, incidents and time to resolve. Never a key value. Not an audit opinion.</p>
            {data && data.events.length > 0 && <div className="list" style={{ border: "1px solid var(--line)", borderRadius: 10, maxHeight: 300, overflow: "auto" }}>{data.events.map((e) => (
              <div key={e.id} className="item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><div><b style={{ fontSize: 13.5 }}>{e.kind.replace(/_/g, " ")}</b> <span className="muted" style={{ fontSize: 13 }}>{String(e.subject.label ?? e.subject.source ?? "")}</span><div className="imeta"><span>{new Date(e.at).toLocaleString()}</span>{e.actor && <span>{e.actor}</span>}</div></div><span className="mono muted" style={{ fontSize: 12 }}>{e.hash}</span></div>
            ))}</div>}
          </>
        )}
      </div>
    </section>
  );
}
