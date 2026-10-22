"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, ApiError, ErrorNote, fmtUsd, useApi, useToast } from "@/components/ui";
import SpendChart from "@/components/SpendChart";
import type { KeyView, Me } from "@/lib/types";
import { flaggedDays } from "@/lib/core/risk";

function SpendInner() {
  const toast = useToast();
  const q = useSearchParams();
  const { data, error, reload } = useApi<{ keys: KeyView[] }>("/api/keys");
  const settings = useApi<{ spikeSensitivity: number; isAdmin: boolean }>("/api/settings");
  const me = useApi<Me>("/api/me").data;
  const [keyId, setKeyId] = useState<string>("");
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [usd, setUsd] = useState("");
  const [csv, setCsv] = useState("");
  const [k, setK] = useState(4);
  const [err, setErr] = useState<ApiError | string | null>(null);
  useEffect(() => { if (settings.data) setK(settings.data.spikeSensitivity); }, [settings.data]);
  const ai = data?.keys.filter((x) => x.isAI) ?? [];
  useEffect(() => { if (!keyId && ai.length) setKeyId(q.get("key") ?? ai[0].id); }, [ai, keyId, q]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const key = ai.find((x) => x.id === keyId);
  const flagged = key ? [...flaggedDays(key.series, k)].reverse() : [];

  async function save(body: Record<string, unknown>, msg: (r: { saved: number; unmatched: string[] }) => string) {
    setErr(null);
    try { const r = await api<{ saved: number; unmatched: string[] }>("/api/spend", { body: { keyId, ...body } }); toast(msg(r)); setUsd(""); setCsv(""); await reload(); }
    catch (e) { setErr(e as ApiError); }
  }
  async function saveK(v: number) { setK(v); try { await api("/api/settings", { method: "PUT", body: { spikeSensitivity: v } }); } catch (e) { setErr(e as ApiError); } }

  return (
    <>
      <div className="head"><div><h1>Spend</h1><p>Daily dollars per key. A spike is judged against the median and spread of the 14 days before it.</p></div></div>
      {me?.plan === "free" && <ErrorNote error={new ApiError(402, "Spend tracking and spike alerts are part of the Startup plan.", "UPGRADE")} />}
      <ErrorNote error={err} />
      {!ai.length ? <div className="panel empty">No AI keys tracked yet.</div> : (
        <>
          <div className="row-btns">
            <label className="field" style={{ minWidth: 240 }}><span>Key</span><select value={keyId} onChange={(e) => setKeyId(e.target.value)}>{ai.map((x) => <option key={x.id} value={x.id}>{x.label} ({x.providerName} …{x.last4})</option>)}</select></label>
          </div>
          {key && <section className="panel"><div className="panel-h"><h2>{key.label}</h2><span className="label">30 days {fmtUsd(key.spend30)}</span></div><div className="pad"><SpendChart series={key.series} sensitivity={k} height={220} /><p className="muted" style={{ fontSize: 13, marginTop: 8 }}>Bars: daily spend · dashed: 14-day median · dotted red: spike threshold · red bars: flagged days.</p></div></section>}
          <div className="grid2">
            <section className="panel">
              <div className="panel-h"><h2>Add spend</h2></div>
              <div className="pad" style={{ display: "grid", gap: 14 }}>
                <div className="fields">
                  <label className="field"><span>Day</span><input type="date" value={day} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDay(e.target.value)} /></label>
                  <label className="field"><span>Amount (USD)</span><input inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} placeholder="38.20" /></label>
                </div>
                <button className="primary" disabled={!usd || !keyId} onClick={() => save({ day, usd: Number(usd.replace(/[$,]/g, "")) }, () => "Saved.")}>Save day</button>
                <label className="field"><span>Or import CSV (YYYY-MM-DD,amount per line)</span><textarea rows={5} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"2026-10-01,38.20\n2026-10-02,41.05"} /></label>
                <div className="row-btns"><button disabled={!csv.trim() || !keyId} onClick={() => save({ csv }, (r) => `${r.saved} days imported.`)}>Import</button>
                  <label className="btn small">Choose CSV file<input type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); e.target.value = ""; }} /></label></div>
                <p className="muted" style={{ fontSize: 13 }}>Or send spend automatically every day with the runner (Settings → Spend runner).</p>
              </div>
            </section>
            <section className="panel">
              <div className="panel-h"><h2>Spike sensitivity</h2><span className="label mono">k = {k}</span></div>
              <div className="pad" style={{ display: "grid", gap: 10 }}>
                <input type="range" min={2.5} max={7} step={0.5} value={k} onChange={(e) => setK(Number(e.target.value))} onMouseUp={(e) => saveK(Number((e.target as HTMLInputElement).value))} onTouchEnd={(e) => saveK(Number((e.target as HTMLInputElement).value))} onKeyUp={(e) => saveK(Number((e.target as HTMLInputElement).value))} disabled={!settings.data?.isAdmin} aria-label="Spike sensitivity" />
                <div className="row-btns" style={{ justifyContent: "space-between", fontSize: 13 }}><span className="muted">2.5 · more alerts</span><span className="muted">7 · fewer alerts</span></div>
                <h2 style={{ marginTop: 10 }}>Spike log</h2>
                {flagged.length ? <div className="list">{flagged.map((d) => <div key={d} className="item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="mono">{d}</span><span className="pill crit">{fmtUsd(key!.series.find((s) => s.day === d)!.usd)}</span></div>)}</div> : <p className="muted">No spikes at this sensitivity.</p>}
              </div>
            </section>
          </div>
        </>
      )}
    </>
  );
}
export default function Spend() { return <Suspense><SpendInner /></Suspense>; }
