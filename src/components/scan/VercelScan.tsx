"use client";
import { useState } from "react";
import Link from "next/link";
import { api, ApiError, ErrorNote, useApi, useToast } from "@/components/ui";

interface Data { available: boolean; connections: { installationId: string; team: boolean; checkedAt: string | null }[] }
interface Result { projects: number; variables: number; secrets: number; tracked: number; over: number; notes: string[] }

export default function VercelScan() {
  const toast = useToast();
  const { data, reload } = useApi<Data>("/api/vercel");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  if (!data?.connections || (!data.available && !data.connections.length)) return null;

  async function check(installationId: string) {
    setBusy(true); setErr(null); setResult(null);
    try { setResult(await api<Result>("/api/vercel/sync", { body: { installationId } })); toast("Vercel checked."); await reload(); } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  }
  async function stop(installationId: string) {
    setErr(null);
    try { await api("/api/vercel", { method: "DELETE", body: { installationId } }); setResult(null); await reload(); } catch (e) { setErr(e as ApiError); }
  }
  return (
    <section className="panel">
      <div className="panel-h"><div><h2>Read your Vercel variables</h2><p className="muted">Read-only. Finds keys in your projects and tracks them. Vercel never shows a saved Secret again, so those are tracked by name. Values are read and dropped.</p></div></div>
      <div className="pad" style={{ display: "grid", gap: 14 }}>
        <ErrorNote error={err} />
        {!data.connections.length && <div className="row-btns"><a className="btn primary" href="/api/vercel/install">Connect Vercel</a></div>}
        {data.connections.map((c) => (
          <div key={c.installationId} className="item two">
            <div><b>{c.team ? "Vercel team" : "Vercel account"}</b><div className="imeta"><span>{c.checkedAt ? `checked ${new Date(c.checkedAt).toLocaleString()}` : "not checked yet"}</span></div></div>
            <div className="row-btns"><button className="primary" disabled={busy} onClick={() => check(c.installationId)}>{busy ? "Reading…" : "Check and track"}</button><button onClick={() => stop(c.installationId)}>Disconnect</button></div>
          </div>
        ))}
        {result && <>
          <p><b>{result.projects} project{result.projects === 1 ? "" : "s"}, {result.variables} variable{result.variables === 1 ? "" : "s"}.</b> {result.tracked} key{result.tracked === 1 ? "" : "s"} tracked. {result.secrets} saved as Secret, which Vercel does not let anyone read.</p>
          {result.over > 0 && <p className="muted">{result.over} more key{result.over === 1 ? "" : "s"} found. The free plan tracks 3.</p>}
          {result.notes.map((n) => <p key={n} className="muted">{n}</p>)}
          {result.tracked > 0 && <Link className="btn" href="/app/keys">View inventory</Link>}
        </>}
      </div>
    </section>
  );
}
