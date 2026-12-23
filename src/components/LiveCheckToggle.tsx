"use client";
import { useState } from "react";
import { api, ApiError, ErrorNote, useApi, useToast } from "@/components/ui";

/** The workspace's opt-in for testing keys found in repos. Off until an admin turns it on. */
export default function LiveCheckToggle() {
  const toast = useToast();
  const { data, reload, setData } = useApi<{ liveCheck: boolean; isAdmin: boolean }>("/api/settings");
  const [err, setErr] = useState<ApiError | null>(null);
  if (!data) return null;
  async function set(on: boolean) {
    setErr(null); setData({ ...data!, liveCheck: on });
    try { await api("/api/settings", { method: "PUT", body: { liveCheck: on } }); toast(on ? "On. The next check of each repo tests its keys." : "Off. Keys are no longer tested."); await reload(); } catch (e) { setErr(e as ApiError); await reload(); }
  }
  return (
    <div>
      <label className="check"><input type="checkbox" checked={!!data.liveCheck} disabled={!data.isAdmin} onChange={(e) => set(e.target.checked)} /><span><b>Test whether keys found in repos still work.</b> <span className="muted">Each key is used for one free, read-only call to the provider that issued it, then dropped. It is never stored. Your provider may log the call. Only turn this on for keys you are allowed to use.{data.isAdmin ? "" : " Only a workspace admin can change this."}</span></span></label>
      {err && <ErrorNote error={err} />}
    </div>
  );
}
