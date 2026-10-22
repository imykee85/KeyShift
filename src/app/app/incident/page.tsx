"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError, copyText, ErrorNote, fmtUsd, masked, useApi, useToast } from "@/components/ui";
import type { KeyView, Me } from "@/lib/types";
import { HOSTS } from "@/lib/core/playbook";
import { incidentStatus } from "@/lib/core/messages";

const EXTRA = ["Database passwords and connection strings", "Unfamiliar provider usage in the past two weeks", "Deploy tokens", "Webhook secrets"];

function IncidentInner() {
  const toast = useToast();
  const q = useSearchParams();
  const { data, error, reload } = useApi<{ keys: KeyView[] }>("/api/keys");
  const me = useApi<Me>("/api/me").data;
  const [host, setHost] = useState(q.get("host") ?? "");
  const [started] = useState(() => new Date().toISOString().slice(0, 10));
  const [extra, setExtra] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState("");
  const [err, setErr] = useState<ApiError | string | null>(null);
  const hosts = useMemo(() => [...new Set((data?.keys ?? []).flatMap((k) => k.hosts))], [data]);
  useEffect(() => { if (!host && hosts.length) setHost(hosts[0]); }, [hosts, host]);
  const onHost = (data?.keys ?? []).filter((k) => k.hosts.includes(host))
    .sort((a, b) => Number(b.public || b.hardcoded) - Number(a.public || a.hardcoded) || b.spend30 - a.spend30);
  const isDone = (k: KeyView) => !!k.lastRotatedAt && k.lastRotatedAt >= started;
  const done = onHost.filter(isDone).length;
  const auto = incidentStatus({ host: HOSTS[host]?.label ?? host, done, total: onHost.length, remaining: onHost.filter((k) => !isDone(k)).map((k) => k.label) });
  useEffect(() => setStatus(auto), [auto]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;

  async function rotate(ids: string[]) {
    setErr(null);
    try { await api("/api/rotations", { body: { ids, method: "incident" } }); toast(`${ids.length} recorded as rotated today.`); await reload(); } catch (e) { setErr(e as ApiError); }
  }

  return (
    <>
      <div className="head"><div><h1>Incident mode</h1><p>A host reported a breach. Rotate every secret it held, update every other place each key lives, then revoke.</p></div></div>
      {me?.plan === "free" && <ErrorNote error={new ApiError(402, "Incident mode records rotations on the Startup plan. You can still use this list as a checklist.", "UPGRADE")} />}
      <ErrorNote error={err} />
      {!hosts.length ? <div className="panel empty">No keys tracked yet. <Link className="btn primary" href="/app/scan">Scan a file</Link></div> : (
        <>
          <div className="row-btns"><label className="field" style={{ minWidth: 220 }}><span>Breached host</span><select value={host} onChange={(e) => setHost(e.target.value)}>{hosts.map((h) => <option key={h} value={h}>{HOSTS[h]?.label ?? h}</option>)}</select></label></div>
          <section className="panel">
            <div className="panel-h"><h2>{done} of {onHost.length} rotated</h2><button className="primary small" disabled={done === onHost.length || me?.plan === "free"} onClick={() => rotate(onHost.filter((k) => !isDone(k)).map((k) => k.id))}>Record all remaining as rotated today</button></div>
            <div className="pad" style={{ paddingBottom: 0 }}><div className="bar"><i style={{ width: `${onHost.length ? (done / onHost.length) * 100 : 0}%` }} /></div></div>
            <div className="list">{onHost.map((k) => (
              <div key={k.id} className="item" style={{ gridTemplateColumns: "22px minmax(0,1fr) auto" }}>
                <input type="checkbox" style={{ width: 18, height: 18 }} checked={isDone(k)} disabled={isDone(k) || me?.plan === "free"} onChange={() => rotate([k.id])} aria-label={`Mark ${k.label} rotated`} />
                <div style={{ minWidth: 0 }}><Link href={`/app/keys/${k.id}`} className="iname" style={{ textDecoration: "none" }}>{k.label}</Link>
                  <div className="imeta"><span>{k.providerName}</span><span className="mono">{masked(k)}</span>{k.hosts.length > 1 && <span className="pill warn">also on {k.hosts.filter((h) => h !== host).map((h) => HOSTS[h]?.label ?? h).join(", ")}: update there before revoking</span>}</div></div>
                <div className="row-btns">{(k.public || k.hardcoded) && <span className="pill crit">exposed</span>}{k.isAI && <span className="muted num" style={{ fontSize: 13 }}>{fmtUsd(k.spend30)}</span>}</div>
              </div>
            ))}</div>
          </section>
          <div className="grid2">
            <section className="panel">
              <div className="panel-h"><h2>Status update</h2><button className="small" onClick={async () => toast((await copyText(status)) ? "Copied." : "Copy blocked. Select the text instead.")}>Copy</button></div>
              <div className="pad"><textarea rows={5} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status update" /><p className="muted" style={{ fontSize: 13, marginTop: 8 }}>Generic on purpose. Add facts only from the host's own statement.</p></div>
            </section>
            <section className="panel">
              <div className="panel-h"><h2>Beyond keys</h2></div>
              <div className="steps">{EXTRA.map((x) => <label key={x} className={`step ${extra[x] ? "done" : ""}`}><input type="checkbox" checked={!!extra[x]} onChange={(e) => setExtra({ ...extra, [x]: e.target.checked })} /><b>{x}</b></label>)}</div>
            </section>
          </div>
        </>
      )}
    </>
  );
}
export default function Incident() { return <Suspense><IncidentInner /></Suspense>; }
