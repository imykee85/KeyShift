"use client";
import { useState } from "react";
import Link from "next/link";
import { api, ApiError, ErrorNote, useApi, useToast } from "@/components/ui";
import { CONCENTRATION_ADVICE, RADIUS_ADVICE } from "@/lib/core/incident";
import { HOSTS } from "@/lib/core/playbook";

interface R { runtimes: { runtime: string; aiKeys: string[]; otherKeys: string[]; hosts: string[]; components: { id: string; kind: string; name: string; highConcentration: boolean }[] }[]; components: { id: string; kind: string; name: string; version: string | null; highConcentration: boolean; runtimes: string[] }[] }

export default function Radius() {
  const toast = useToast();
  const { data, error, reload } = useApi<R>("/api/radius");
  const [form, setForm] = useState({ kind: "package", name: "", version: "", runtimes: [] as string[], highConcentration: false });
  const [err, setErr] = useState<ApiError | string | null>(null);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  async function add() { setErr(null); try { await api("/api/components", { body: form }); toast("Component saved."); setForm({ ...form, name: "", version: "", runtimes: [] }); reload(); } catch (e) { setErr(e as ApiError); } }
  return (
    <>
      <div className="head"><div><Link href="/app/keys" className="muted" style={{ fontSize: 13 }}>← Keys</Link><h1 style={{ marginTop: 6 }}>Blast radius map</h1><p>Any code running in a runtime can read every key in it. Fewer keys per runtime means a smaller incident.</p></div></div>
      <ErrorNote error={err} />
      <section className="panel tbl">
        {data.runtimes.length ? <table><thead><tr><th>Runtime</th><th>AI keys</th><th>Other secrets</th><th>Hosts</th><th>Known components</th></tr></thead><tbody>
          {data.runtimes.map((r) => {
            const hot = r.aiKeys.length >= 3 || r.components.some((c) => c.highConcentration);
            return (<tr key={r.runtime} style={hot ? { background: "var(--crit-soft)" } : undefined}>
              <td><b className="mono">{r.runtime}</b>{hot && <div><span className="pill crit">{r.aiKeys.length >= 3 ? `${r.aiKeys.length} AI keys in one place` : "high concentration"}</span></div>}</td>
              <td title={r.aiKeys.join("\n")} className="num">{r.aiKeys.length}</td><td title={r.otherKeys.join("\n")} className="num">{r.otherKeys.length}</td>
              <td>{r.hosts.map((h) => HOSTS[h]?.label ?? h).join(", ")}</td>
              <td>{r.components.map((c) => <span key={c.id} className={`pill ${c.highConcentration ? "crit" : "plain"}`} style={{ marginRight: 4 }}>{c.name}</span>)}</td>
            </tr>);
          })}
        </tbody></table> : <div className="empty">No keys yet. Add them on Scan with their project and environment.</div>}
      </section>
      {data.runtimes.some((r) => r.aiKeys.length >= 3 || r.components.some((c) => c.highConcentration)) && (
        <section className="panel"><div className="panel-h"><h2>Reduce the damage before it happens</h2></div>
          <ul className="pad" style={{ margin: 0, paddingLeft: 34, display: "grid", gap: 6 }}>{[...RADIUS_ADVICE, CONCENTRATION_ADVICE].map((t) => <li key={t}>{t}</li>)}</ul></section>
      )}
      <section className="panel">
        <div className="panel-h"><h2>Components</h2><span className="label">Packages, images, workflows and tools, and where they run</span></div>
        <div className="list">{data.components.filter((c) => c.kind !== "host" && c.kind !== "vendor").map((c) => (
          <div key={c.id} className="item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <div><b>{c.name}</b>{c.version && <span className="muted"> {c.version}</span>}<div className="imeta"><span>{c.kind}</span><span>{c.runtimes.join(", ") || "runtime not set"}</span></div></div>
            <div className="row-btns"><label className="check" style={{ fontSize: 13 }}><input type="checkbox" checked={c.highConcentration} onChange={async (e) => { await api(`/api/components/${c.id}`, { method: "PATCH", body: { highConcentration: e.target.checked } }).catch((x) => setErr(x)); reload(); }} />Holds many keys (gateway)</label><Link className="btn small" href={`/app/incident?kind=${c.kind}&name=${encodeURIComponent(c.name)}`}>Declare incident</Link></div>
          </div>
        ))}</div>
        <div className="pad" style={{ display: "grid", gap: 10, borderTop: "1px solid var(--line)" }}>
          <div className="fields">
            <label className="field"><span>Kind</span><select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option value="package">Package</option><option value="image">Container image</option><option value="workflow">CI workflow</option><option value="tool">Tool or binary</option></select></label>
            <label className="field"><span>Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="litellm" maxLength={120} /></label>
            <label className="field"><span>Version (optional)</span><input value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} placeholder="1.67.2" maxLength={60} /></label>
          </div>
          <div className="row-btns">{data.runtimes.map((r) => <label key={r.runtime} className="check pill plain" style={{ padding: "8px 10px" }}><input type="checkbox" checked={form.runtimes.includes(r.runtime)} onChange={(e) => setForm({ ...form, runtimes: e.target.checked ? [...form.runtimes, r.runtime] : form.runtimes.filter((x) => x !== r.runtime) })} />{r.runtime}</label>)}</div>
          <div className="row-btns"><label className="check"><input type="checkbox" checked={form.highConcentration} onChange={(e) => setForm({ ...form, highConcentration: e.target.checked })} />Holds many provider keys (an AI gateway or proxy)</label><button className="primary small" disabled={!form.name.trim()} onClick={add}>Save component</button></div>
        </div>
      </section>
    </>
  );
}
