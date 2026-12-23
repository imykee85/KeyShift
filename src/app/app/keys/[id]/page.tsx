"use client";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, ErrorNote, fmtUsd, masked, sha256Hex, useApi, useToast } from "@/components/ui";
import SpendChart from "@/components/SpendChart";
import type { KeyView } from "@/lib/types";
import { HOSTS, PROVIDER_TIPS, ROTATION_CHOICES, stepsFor } from "@/lib/core/playbook";
import { KeyField } from "@/components/KeyArt";
import CapEditor from "@/components/CapEditor";
import { scanText } from "@/lib/core/detect";

type Detail = KeyView & { rotations: { id: string; method: string; by: string | null; at: string; newFingerprint: string | null }[] };

export default function KeyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const toast = useToast();
  const { data, error, reload, setData } = useApi<{ key: Detail }>(`/api/keys/${id}`);
  const [err, setErr] = useState<ApiError | string | null>(null);
  const [newKey, setNewKey] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const k = data.key;
  const steps = stepsFor(k);
  const done = steps.filter((s) => k.playbook[s.id]).length;

  async function patch(body: Record<string, unknown>, msg?: string) {
    setErr(null);
    try { await api(`/api/keys/${id}`, { method: "PATCH", body }); if (msg) toast(msg); await reload(); } catch (e) { setErr(e as ApiError); }
  }
  async function toggleStep(step: string, on: boolean) {
    const playbook = { ...k.playbook, [step]: on };
    setData({ key: { ...k, playbook } });
    await patch({ playbook });
  }
  async function rotated() {
    setErr(null);
    let newFingerprint: string | null = null, newLast4: string | undefined, newPrefix: string | null = null;
    if (newKey.trim()) {
      // The new key is hashed here and only its fingerprint is sent. Check it is a real key of the same provider first.
      const name = (k.locations.find((l) => l.varName)?.varName ?? k.label).replace(/[^A-Za-z0-9_]/g, "_");
      const f = await scanText(`${name}=${newKey.trim()}`, "pasted", sha256Hex);
      setNewKey("");
      if (!f.length) { setErr("That doesn't look like a key. Leave the box empty to record the rotation without it."); return; }
      newFingerprint = f[0].fingerprint; newLast4 = f[0].last4; newPrefix = f[0].prefix;
    }
    try { await api("/api/rotations", { body: { ids: [id], method: done === steps.length ? "playbook" : "manual", newFingerprint, newLast4, newPrefix } }); toast("Rotation recorded. Reminder reset."); window.scrollTo({ top: 0, behavior: "smooth" }); await reload(); } catch (e) { setErr(e as ApiError); }
  }
  async function remove() {
    try { await api(`/api/keys/${id}`, { method: "DELETE" }); router.push("/app/keys"); } catch (e) { setErr(e as ApiError); }
  }

  return (
    <>
      <Link href="/app/keys" className="label">← Keys</Link>
      <KeyField seed={k.fingerprint} tail={k.last4} hot={k.public || k.hardcoded || k.committed || k.activeSpike || k.openIncidents > 0} turn={k.rotations.length}>
        <h1 className="mono">{k.label}</h1>
        <p>{k.providerName} · <span className="mono">{masked(k)}</span></p>
        <div className="grow">
          {k.openIncidents > 0 && <Link className="pill" href="/app/incident">In an open incident</Link>}
          <div><b>{k.risk.level}, risk {k.risk.score}</b>{k.risk.reasons.map((r) => <p key={r}>{r}</p>)}{k.live && k.liveCheckedAt && <p>{k.live === "live" ? `${k.providerName} accepted it` : `${k.providerName} rejected it`} on {new Date(k.liveCheckedAt).toLocaleString()}</p>}</div>
          <a className="btn primary" href="#playbook">{done ? "Continue the playbook" : "Start the playbook"}</a>
        </div>
      </KeyField>
      <ErrorNote error={err} />
      <div className="grid2">
        <div>
          <section className="panel" id="playbook">
            <div className="panel-h"><h2>Rotation playbook</h2><span className="label">{done} of {steps.length}</span></div>
            <div className="pad" style={{ paddingBottom: 0 }}><div className="bar"><i style={{ width: `${(done / steps.length) * 100}%` }} /></div></div>
            <div className="steps">
              {steps.map((s) => (
                <label key={s.id} className={`step ${k.playbook[s.id] ? "done" : ""}`}>
                  <input type="checkbox" checked={!!k.playbook[s.id]} onChange={(e) => toggleStep(s.id, e.target.checked)} />
                  <div><b>{s.title}</b>{s.id === "create" ? <span className="muted">Name it {k.label.toLowerCase()}-{new Date().toISOString().slice(0, 10).replace(/-/g, "")}.</span> : s.id === "update" ? (
                    <div className="imeta" style={{ display: "grid", gap: 6, marginTop: 6 }}>{k.locations.map((l) => <span key={l.id}><b style={{ color: "var(--ink)", display: "inline" }}>{HOSTS[l.host]?.label ?? l.host}</b> · {l.ref}{l.varName ? ` · ${l.varName}` : ""}. {HOSTS[l.host]?.note}</span>)}</div>
                  ) : s.detail ? <span className="muted">{s.detail}</span> : null}</div>
                </label>
              ))}
            </div>
            <div className="pad" style={{ display: "grid", gap: 10, borderTop: "1px solid var(--line)" }}>
              <label className="field"><span>New key (optional, hashed in your browser, never sent)</span><input type="password" autoComplete="off" value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="Paste the new key to track its fingerprint" /></label>
              <div className="row-btns"><button className="primary" onClick={rotated}>Mark rotated today</button>{PROVIDER_TIPS[k.provider] && <span className="muted" style={{ fontSize: 16.5 }}>Tip: {PROVIDER_TIPS[k.provider]}</span>}</div>
            </div>
          </section>
          {k.isAI && <section className="panel"><div className="panel-h"><h2>Spend</h2><span className="label">{k.spendAsOf ? `30 days ${fmtUsd(k.spend30)} · data as of ${k.spendAsOf}` : "no data yet"}</span></div><div className="pad"><SpendChart series={k.series} /><p className="muted" style={{ fontSize: 16.5, marginTop: 8 }}>Add daily amounts on <Link href={`/app/spend?key=${k.id}`}>Spend</Link> or with the runner.</p></div></section>}
        </div>
        <div>
          <section className="panel">
            <div className="panel-h"><h2>Details</h2></div>
            <div className="pad" style={{ display: "grid", gap: 12 }}>
              <label className="field"><span>Label</span><input defaultValue={k.label} maxLength={120} onBlur={(e) => e.target.value.trim() && e.target.value !== k.label && patch({ label: e.target.value }, "Saved.")} /></label>
              <label className="field"><span>Owner</span><input defaultValue={k.ownerName ?? ""} maxLength={80} placeholder="Who rotates it" onBlur={(e) => e.target.value !== (k.ownerName ?? "") && patch({ ownerName: e.target.value }, "Saved.")} /></label>
              <label className="field"><span>Rotation policy</span><select value={k.rotationDays} onChange={(e) => patch({ rotationDays: Number(e.target.value) }, "Policy saved.")}>{ROTATION_CHOICES.map((d) => <option key={d} value={d}>Every {d} day{d === 1 ? "" : "s"}</option>)}</select></label>
              <label className="field"><span>Last rotated</span><input type="date" defaultValue={k.lastRotatedAt ?? ""} max={new Date().toISOString().slice(0, 10)} onChange={(e) => patch({ lastRotatedAt: e.target.value || null }, "Saved.")} /></label>
              {k.isAI && <CapEditor k={k} onSave={(b) => patch(b, "Cap saved.")} />}
            </div>
          </section>
          <section className="panel">
            <div className="panel-h"><h2>Where it lives</h2></div>
            <div className="list">{k.locations.map((l) => (
              <div key={l.id} className="item two">
                <div style={{ minWidth: 0 }}><b>{HOSTS[l.host]?.label ?? l.host}</b> <span className="muted">{l.ref}</span><div className="imeta">{l.varName && <span className="mono">{l.varName}</span>}{l.runtimeRef && !l.gitTracked && <span>runs in {l.runtimeRef}</span>}{l.context !== "runtime" && !l.gitTracked && <span>{l.context.replace("_", " ")}</span>}{l.tool && <span>{l.tool.replace("_", " ")}</span>}{l.exposure === "public" && <span className="pill crit">in browser</span>}{l.exposure === "hardcoded" && <span className="pill warn">hardcoded</span>}{l.agentReadable && <span className="pill crit">agent-readable inline key</span>}{l.fileMode && (parseInt(l.fileMode, 8) & 4) !== 0 && <span className="pill warn">world-readable {l.fileMode}</span>}{l.publicRepo ? <span className="pill crit">public repo</span> : l.gitTracked && !l.inHistory && <span className="pill warn">in git</span>}{l.inHistory && <span className="pill warn">deleted from the files, still in git history</span>}{l.commitSha && l.runtimeRef && <a href={`https://github.com/${l.runtimeRef}/commit/${l.commitSha}`} target="_blank" rel="noreferrer">commit {l.commitSha.slice(0, 7)}{l.committedAt ? `, ${new Date(l.committedAt).toLocaleDateString()}` : ""}</a>}</div></div>
                {k.locations.length > 1 && <button className="small" onClick={async () => { await api(`/api/keys/${id}/locations/${l.id}`, { method: "DELETE" }).catch((e) => setErr(e)); reload(); }}>Remove</button>}
              </div>
            ))}</div>
          </section>
          <section className="panel">
            <div className="panel-h"><h2>Rotation log</h2></div>
            <div className="list">{k.rotations.length ? k.rotations.map((r) => <div key={r.id} className="item two"><div>{new Date(r.at).toLocaleDateString()} · {r.method}<div className="imeta">{r.by && <span>{r.by}</span>}{r.newFingerprint && <span className="mono">new {r.newFingerprint}…</span>}</div></div></div>) : <div className="empty">No rotations recorded yet.</div>}</div>
          </section>
          <div className="row-btns">{confirmDelete ? <><button className="danger" onClick={remove}>Yes, stop tracking it</button><button onClick={() => setConfirmDelete(false)}>Keep it</button></> : <button className="danger" onClick={() => setConfirmDelete(true)}>Stop tracking this key</button>}</div>
        </div>
      </div>
    </>
  );
}
