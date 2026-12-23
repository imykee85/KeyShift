"use client";
import { useState } from "react";
import { api, ApiError, copyText, ErrorNote, useApi, useToast } from "@/components/ui";

interface A { id: string; name: string; by: string; canWrite: boolean; createdAt: string; lastUsedAt: string | null }
const PKG = "https://usekeyshift.dev/keyshift-2.tgz";

/** Connect a coding agent (Claude Code, Cursor, any MCP client). */
export default function AgentsPanel() {
  const toast = useToast();
  const { data, reload } = useApi<{ agents: A[] }>("/api/agents");
  const [name, setName] = useState("Claude Code");
  const [write, setWrite] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function make() {
    setErr(null); setBusy(true);
    try { setToken((await api<{ token: string }>("/api/agents", { body: { name, canWrite: write } })).token); await reload(); } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  }
  async function remove(id: string) {
    setErr(null);
    try { await api("/api/agents", { method: "DELETE", body: { id } }); toast("Removed. That agent no longer has access."); await reload(); } catch (e) { setErr(e as ApiError); }
  }
  const claude = `claude mcp add keyshift --env KEYSHIFT_TOKEN=${token} -- npx -y ${PKG} mcp`;
  const other = JSON.stringify({ mcpServers: { keyshift: { command: "npx", args: ["-y", PKG, "mcp"], env: { KEYSHIFT_TOKEN: token } } } }, null, 2);
  const block = (title: string, text: string) => <div style={{ display: "grid", gap: 8 }}><div className="row-btns" style={{ justifyContent: "space-between" }}><b>{title}</b><button className="small" onClick={async () => toast((await copyText(text)) ? "Copied." : "Select and copy it.")}>Copy</button></div><div className="code-block">{text}</div></div>;
  return (
    <section className="panel" id="agents">
      <div className="panel-h"><h2>Agents</h2></div>
      <div className="pad" style={{ display: "grid", gap: 16 }}>
        <p className="muted">Let your coding agent find keys in your project, see what is at risk and help you rotate it. It works with names, places and the last 4 characters. It never gets a key value from KeyShift.</p>
        <ErrorNote error={err} />
        {token ? <>
          <div className="notice info"><span>Copy this now. It won&apos;t be shown again.</span><button className="small" onClick={() => setToken(null)}>Done</button></div>
          {block("Claude Code: run this in your terminal", claude)}
          {block("Cursor and other agents: add this to the MCP settings", other)}
          <p className="muted">Keep it in your own settings, not in a file you commit. Then ask your agent: “Use KeyShift to check this project for exposed keys.”</p>
        </> : <>
          <label className="field"><span>Agent name</span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /><span><b>Let it make changes.</b> <span className="muted">Add keys it finds, tick rotation steps and record rotations. Off means it can only read.</span></span></label>
          <div><button className="primary" disabled={busy || !name.trim()} onClick={make}>Connect an agent</button></div>
        </>}
        {!!data?.agents?.length && <div className="list">{data.agents.map((a) => (
          <div key={a.id} className="item two"><div><b>{a.name}</b><div className="imeta">{a.by && <span>{a.by}</span>}<span>{a.canWrite ? "can make changes" : "read only"}</span><span>{a.lastUsedAt ? `used ${new Date(a.lastUsedAt).toLocaleString()}` : "not used yet"}</span></div></div><button className="small" onClick={() => remove(a.id)}>Remove</button></div>
        ))}</div>}
      </div>
    </section>
  );
}
