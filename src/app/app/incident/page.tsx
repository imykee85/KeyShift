"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError, ErrorNote, useApi } from "@/components/ui";
import type { KeyView, Me } from "@/lib/types";
import { SOURCE_KINDS, type SourceKind } from "@/lib/core/incident";
import { HOSTS } from "@/lib/core/playbook";

interface List { incidents: { id: string; sourceKind: string; sourceName: string; status: string; verification: string; createdAt: string; total: number; done: number }[]; runtimes: string[]; components: { kind: string; name: string }[] }

function Declare() {
  const router = useRouter();
  const q = useSearchParams();
  const { data, error } = useApi<List>("/api/incidents");
  const keys = useApi<{ keys: KeyView[] }>("/api/keys").data?.keys ?? [];
  const me = useApi<Me>("/api/me").data;
  const [kind, setKind] = useState<SourceKind>((SOURCE_KINDS.find((k) => k.id === q.get("kind"))?.id) ?? "host");
  const [name, setName] = useState(q.get("name") ?? (q.get("host") ? HOSTS[q.get("host")!]?.label ?? q.get("host")! : ""));
  const [known, setKnown] = useState(false);
  const [start, setStart] = useState(""); const [end, setEnd] = useState(""); const [ongoing, setOngoing] = useState(false);
  const [url, setUrl] = useState(""); const [vendor, setVendor] = useState(false);
  const [ask, setAsk] = useState<null | "runtimes">(null);
  const [runtimes, setRuntimes] = useState<string[]>([]);
  const [keyIds, setKeyIds] = useState<string[]>([]);
  const [err, setErr] = useState<ApiError | string | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const suggestions = [...new Set([...(kind === "host" ? Object.values(HOSTS).map((h) => h.label) : []), ...data.components.filter((c) => c.kind === kind).map((c) => c.name)])];

  async function declare(rt?: string[] | "all") {
    setErr(null); setBusy(true);
    try {
      const r = await api<{ id: string }>("/api/incidents", { body: { kind, name, windowStart: known && start ? start : null, windowEnd: known && end && !ongoing ? end : null, statementUrl: url || null, vendorConfirmed: vendor, runtimes: rt, keyIds: kind === "vendor" && keyIds.length ? keyIds : undefined } });
      router.push(`/app/incident/${r.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "NEEDS_RUNTIMES") setAsk("runtimes"); else setErr(e as ApiError);
    } finally { setBusy(false); }
  }

  return (
    <>
      <div className="head"><div><h1>Incidents</h1><p>Something that held or could read your keys was compromised. Find what was in its reach and what to rotate first.</p></div></div>
      {me?.plan === "free" && <ErrorNote error={new ApiError(402, "Incident mode is part of the Startup plan.", "UPGRADE")} />}
      <ErrorNote error={err} />
      {data.incidents.length > 0 && (
        <section className="panel"><div className="panel-h"><h2>Your incidents</h2></div><div className="list">
          {data.incidents.map((i) => (
            <Link key={i.id} href={`/app/incident/${i.id}`} className="item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <div><b>{i.sourceName}</b><div className="imeta"><span>{SOURCE_KINDS.find((k) => k.id === i.sourceKind)?.label}</span><span>{new Date(i.createdAt).toLocaleDateString()}</span><span>{i.verification === "vendor_confirmed" ? "vendor-confirmed" : "unverified report"}</span></div></div>
              <div className="row-btns"><span className="muted num" style={{ fontSize: 13 }}>{i.done}/{i.total} rotated</span><span className={`pill ${i.status === "open" ? "crit" : "ok"}`}>{i.status}</span></div>
            </Link>
          ))}
        </div></section>
      )}
      <section className="panel">
        <div className="panel-h"><h2>Declare an incident</h2><span className="label">Takes under a minute</span></div>
        <div className="pad" style={{ display: "grid", gap: 16 }}>
          <div className="field"><span>What was affected?</span><div className="tabsel" role="group">{SOURCE_KINDS.map((k) => <button key={k.id} className="small" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); setAsk(null); }}>{k.label}</button>)}</div></div>
          <label className="field"><span>Name</span><input list="incident-names" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "host" ? "Vercel" : kind === "package" ? "litellm" : kind === "workflow" ? "tj-actions/changed-files" : kind === "image" ? "python:3.12-slim" : kind === "tool" ? "some-cli" : "The AI tool you gave a key to"} maxLength={120} /><datalist id="incident-names">{suggestions.map((s) => <option key={s} value={s} />)}</datalist></label>
          <div className="field"><span>When?</span>
            <label className="check"><input type="checkbox" checked={!known} onChange={(e) => setKnown(!e.target.checked)} />I don't know yet (every key in reach counts as exposed)</label>
            {known && <div className="fields"><label className="field"><span>From</span><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label><label className="field"><span>To</span><input type="date" value={end} disabled={ongoing} onChange={(e) => setEnd(e.target.value)} /></label><label className="check" style={{ alignSelf: "end" }}><input type="checkbox" checked={ongoing} onChange={(e) => setOngoing(e.target.checked)} />Still ongoing</label></div>}
          </div>
          <label className="field"><span>Link to the vendor's statement (optional)</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></label>
          {url && <label className="check"><input type="checkbox" checked={vendor} onChange={(e) => setVendor(e.target.checked)} />This is the vendor's own statement (otherwise it's marked as an unverified report)</label>}
          {kind === "vendor" && <div className="field"><span>Which of your keys did you give {name || "them"}? (none ticked: every key of a matching provider)</span><div className="list" style={{ border: "1px solid var(--line)", borderRadius: 10, maxHeight: 220, overflow: "auto" }}>{keys.map((k) => <label key={k.id} className="check" style={{ padding: "8px 12px" }}><input type="checkbox" checked={keyIds.includes(k.id)} onChange={(e) => setKeyIds(e.target.checked ? [...keyIds, k.id] : keyIds.filter((x) => x !== k.id))} />{k.label} <span className="muted">{k.providerName}</span></label>)}</div></div>}
          {ask === "runtimes" && (
            <div className="notice info" style={{ display: "grid", gap: 10 }}>
              <b>Where does {name} run?</b>
              {data.runtimes.length ? <div className="row-btns">{data.runtimes.map((r) => <label key={r} className="check pill plain" style={{ padding: "8px 10px" }}><input type="checkbox" checked={runtimes.includes(r)} onChange={(e) => setRuntimes(e.target.checked ? [...runtimes, r] : runtimes.filter((x) => x !== r))} />{r}</label>)}</div> : <span>No runtimes recorded yet. Add keys with their project and environment on Scan.</span>}
              <div className="row-btns"><button className="primary small" disabled={!runtimes.length || busy} onClick={() => declare(runtimes)}>Use these</button><button className="small" disabled={!data.runtimes.length || busy} onClick={() => declare("all")}>Not sure (assume all)</button></div>
            </div>
          )}
          <div><button className="primary" disabled={!name.trim() || busy || me?.plan === "free"} onClick={() => declare()}>Declare and show what to rotate</button></div>
          <p className="muted" style={{ fontSize: 13 }}>Keyshift shows what was <b>exposed</b>, not what was stolen. Facts about the incident come only from what you type and the vendor's statement.</p>
        </div>
      </section>
    </>
  );
}
export default function Page() { return <Suspense><Declare /></Suspense>; }
