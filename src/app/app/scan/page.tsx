"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { scanText, exposureScore, overallScore, levelOf, PROVIDERS, type Finding } from "@/lib/core/detect";
import { HOSTS } from "@/lib/core/playbook";
import type { Me } from "@/lib/types";
import { api, ApiError, ErrorNote, RiskPill, sha256Hex, useApi, useToast } from "@/components/ui";
import { KeyGlyph } from "@/components/KeyArt";
import GithubScan from "@/components/scan/GithubScan";

const MAX = 2 * 1024 * 1024;

export default function Scan() {
  const toast = useToast();
  const [text, setText] = useState("");
  const [host, setHost] = useState("vercel");
  const [ref, setRef] = useState("");
  const [clear, setClear] = useState(true);
  const [found, setFound] = useState<Finding[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<ApiError | string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const me = useApi<Me>("/api/me").data;
  const free = me?.plan !== "startup" && me?.plan !== "growth";
  // Free: the 3 riskiest keys of a scan are listed and can be added; the totals still count every key.
  const listed = (found ? [...found] : []).sort((a, b) => exposureScore(b) - exposureScore(a) || Number(b.isAI) - Number(a.isAI)).slice(0, free ? 3 : undefined);
  const locked = (found?.length ?? 0) - listed.length;
  const chosen = listed.filter((f) => pick.has(f.fingerprint));

  async function run(inputs: { text: string; source: string }[]) {
    const all = new Map<string, Finding>();
    for (const i of inputs) for (const f of await scanText(i.text, i.source, sha256Hex)) {
      const g = all.get(f.fingerprint);
      if (g) { g.locations.push(...f.locations); g.public ||= f.public; g.hardcoded ||= f.hardcoded; } else all.set(f.fingerprint, f);
    }
    const list = [...all.values()];
    setFound(list); setPick(new Set(list.map((f) => f.fingerprint))); setErr(null);
    if (clear) setText("");
    toast(`Scanned in your browser. ${list.length} secret${list.length === 1 ? "" : "s"} found.`);
  }
  async function files(list: FileList | null) {
    if (!list) return;
    const inputs = [];
    for (const f of Array.from(list)) { if (f.size > MAX) { toast(`${f.name} is over 2 MB and was skipped.`); continue; } inputs.push({ text: await f.text(), source: f.name }); }
    if (inputs.length) await run(inputs);
  }
  async function add() {
    if (!found) return;
    setBusy(true); setErr(null);
    // Only metadata leaves the browser: provider, fingerprint, format prefix, last 4, variable name, where it lives.
    const keys = chosen.flatMap((f) => {
      const locs = f.locations.length ? f.locations : [{ variable: null, public: f.public, hardcoded: f.hardcoded, source: "pasted", line: 0 }];
      return locs.map((l) => ({ provider: f.provider, fingerprint: f.fingerprint, prefix: f.prefix, last4: f.last4, host, ref: ref || (l.source !== "pasted" ? l.source : "default"), varName: l.variable, label: l.variable ?? undefined, exposure: l.public ? "public" : l.hardcoded ? "hardcoded" : null }));
    });
    try {
      const r = await api<{ added: number; updated: number; leakMatches: number }>("/api/keys", { body: { keys } });
      toast(r.leakMatches ? `${r.added} added. ${r.leakMatches} found in the known-leak list: an incident was opened.` : `${r.added} added, ${r.updated} already tracked.`); setFound(null);
    } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  }

  const score = found ? overallScore(found) : 0;
  return (
    <>
      <div className="head"><div><h1>Scan</h1><p>Runs entirely in this tab. The raw values never leave it; only fingerprints are added to your inventory.</p></div></div>
      <section className="panel" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); files(e.dataTransfer.files); }}>
        <div className="panel-h">
          <span className="label">Paste or drop files (2 MB each)</span>
          <div className="row-btns"><button className="small" onClick={() => fileRef.current?.click()}>Open files</button><input ref={fileRef} type="file" multiple hidden onChange={(e) => { files(e.target.files); e.target.value = ""; }} /></div>
        </div>
        <label htmlFor="scan-src" className="label" style={{ position: "absolute", left: -9999 }}>Text to scan</label>
        <textarea id="scan-src" className="code" spellCheck={false} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder="OPENAI_API_KEY=sk-proj-…" />
        <div className="pad" style={{ display: "grid", gap: 18, paddingTop: 20 }}>
          <div className="fields">
            <label className="field"><span>Where these live</span><select value={host} onChange={(e) => setHost(e.target.value)}>{Object.entries(HOSTS).map(([id, h]) => <option key={id} value={id}>{h.label}</option>)}</select></label>
            <label className="field"><span>Runtime: project and environment (the process that reads these)</span><input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="eclipse-web · production" maxLength={200} /></label>
          </div>
          <div className="row-btns" style={{ justifyContent: "space-between" }}>
            <label className="check"><input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} />Clear the box after scanning</label>
            <button className="primary" disabled={!text.trim()} onClick={() => run([{ text, source: "pasted" }])}>Scan locally</button>
          </div>
        </div>
      </section>
      <ErrorNote error={err} />
      {found && (
        <section className="panel">
          <div className="panel-h">
            <div className="row-btns"><h2>{found.length} found</h2><RiskPill level={levelOf(score)} score={score} /><span className="label">baseline</span></div>
            <div className="row-btns"><Link className="btn small" href="/app/keys">View inventory</Link><button className="primary small" disabled={!chosen.length || busy} onClick={add}>{busy ? "Adding…" : `Add ${chosen.length} to inventory`}</button></div>
          </div>
          {found.length > 0 && <div className="notice info" style={{ margin: "0 0 12px" }}><span>Everything here is readable by any code that runs in this service: <b>{found.filter((f) => f.isAI).length} AI key{found.filter((f) => f.isAI).length === 1 ? "" : "s"}, {found.filter((f) => !f.isAI).length} other secret{found.filter((f) => !f.isAI).length === 1 ? "" : "s"}</b>.</span></div>}
          <div className="list">
            {found.length ? listed.map((f) => (
              <label key={f.fingerprint} className={`item check3 ${f.public ? "is-hot" : ""}`}>
                <input type="checkbox" checked={pick.has(f.fingerprint)} onChange={(e) => { const p = new Set(pick); if (e.target.checked) p.add(f.fingerprint); else p.delete(f.fingerprint); setPick(p); }} />
                <KeyGlyph seed={f.fingerprint} />
                <div style={{ minWidth: 0 }}>
                  <div className="iname">{f.locations[0]?.variable ?? PROVIDERS[f.provider]}</div>
                  <div className="imeta"><span>{PROVIDERS[f.provider]}{f.isAI ? "" : " · other secret"}</span><span className="mono">{(f.prefix ?? "") + "…" + f.last4}</span><span>{f.locations.map((l) => `${l.source}:${l.line}`).join(", ")}</span></div>
                </div>
                <div className="row-btns">{f.public && <span className="pill crit">In the browser</span>}{f.hardcoded && <span className="pill warn">In code</span>}{!f.public && !f.hardcoded && <span className="pill">{f.provider === "google" ? "Meant to be public" : "Server-side"}</span>}</div>
              </label>
            )) : <div className="empty">No keys found. Placeholders, code that only refers to a key, and local test databases are ignored.</div>}
          </div>
          {locked > 0 && <div className="notice info" style={{ marginTop: 12 }}><span>{locked} more {locked === 1 ? "key" : "keys"} found. The free plan lists 3 per scan.</span><a className="btn primary small" href="/app/settings#plan">Upgrade</a></div>}
        </section>
      )}
      <GithubScan />
    </>
  );
}
