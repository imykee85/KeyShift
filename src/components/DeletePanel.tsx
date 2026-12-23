"use client";
import { useState } from "react";
import { api, ApiError, ErrorNote } from "@/components/ui";

export default function DeletePanel() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  async function go() {
    setBusy(true); setErr(null);
    try { await api("/api/workspace", { method: "DELETE", body: { confirm: text } }); location.href = "/"; } catch (e) { setErr(e as ApiError); setBusy(false); }
  }
  return (
    <section className="panel" id="delete">
      <div className="panel-h"><h2>Delete workspace</h2></div>
      <div className="pad" style={{ display: "grid", gap: 14 }}>
        <p className="muted">Removes this workspace, its keys, connections, agents and log for good, and stops billing. If this is your personal workspace, your sign-in is deleted too. The keys themselves keep working at their providers.</p>
        <ErrorNote error={err} />
        <label className="field"><span>Type DELETE to confirm</span><input value={text} autoComplete="off" onChange={(e) => setText(e.target.value)} /></label>
        <div><button className="danger" disabled={text !== "DELETE" || busy} onClick={go}>{busy ? "Deleting…" : "Delete everything"}</button></div>
      </div>
    </section>
  );
}
