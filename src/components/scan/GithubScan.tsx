"use client";
import { useEffect, useState } from "react";
import { api, ApiError, ErrorNote } from "@/components/ui";

interface Repo { fullName: string; defaultBranch: string; private: boolean }
interface Account { installationId: string; account: string; repos: Repo[]; error?: string }
interface Finding { providerName: string; isAI: boolean; prefix: string | null; last4: string; locations: { source: string; variable: string | null; line: number }[]; public: boolean; hardcoded: boolean }
interface Result { repo: string; files: number; truncated: boolean; findings: Finding[]; locked: number }

/** Read-only GitHub repo scan. Only fingerprints and file locations come back. */
export default function GithubScan() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [pick, setPick] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | string | null>(null);

  useEffect(() => {
    api<{ accounts: Account[] }>("/api/github/repos").then((r) => setAccounts(r.accounts)).catch((e) => { setErr(e); setAccounts([]); });
  }, []);

  const repos = (accounts ?? []).flatMap((a) => a.repos.map((r) => ({ ...r, installationId: a.installationId })));

  async function scan() {
    const [installationId, fullName] = pick.split("|");
    if (!installationId || !fullName) return;
    setBusy(true); setErr(null); setResult(null);
    try {
      setResult(await api<Result>("/api/github/scan", { body: { installationId, fullName } }));
    } catch (e) { setErr(e instanceof ApiError ? e : "Could not scan that repo. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <section className="panel" >
      <div className="panel-h"><div><h2>Scan a GitHub repo</h2><p className="muted">Read-only access to the repos you choose. Source is read and dropped; only fingerprints are kept.</p></div></div>
      <div style={{ padding: "4px 0 8px", display: "grid", gap: 14, justifyItems: "start" }}>
        {accounts === null && <p className="muted">Loading…</p>}
        {accounts && accounts.length === 0 && (
          <a className="btn primary" href="/api/github/install">Connect GitHub</a>
        )}
        {accounts && accounts.length > 0 && (
          <>
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Repo to scan">
              <option value="">Choose a repo…</option>
              {repos.map((r) => (<option key={`${r.installationId}|${r.fullName}`} value={`${r.installationId}|${r.fullName}`}>{r.fullName}{r.private ? " (private)" : ""}</option>))}
            </select>
            <div className="btns">
              <button type="button" className="btn primary" onClick={scan} disabled={!pick || busy}>{busy ? "Scanning…" : "Scan repo"}</button>
              <a className="btn" href="/api/github/install">Add more repos</a>
            </div>
            {accounts.filter((a) => a.error).map((a) => <p key={a.installationId} className="muted">{a.account}: {a.error}</p>)}
          </>
        )}
        {err && <ErrorNote error={err} />}
        {result && (
          <div style={{ display: "grid", gap: 8 }}>
            <p><b>{result.repo}</b>: {result.files} files checked{result.truncated ? " (large repo: only part was checked)" : ""}. {result.findings.length + result.locked} key{result.findings.length + result.locked === 1 ? "" : "s"} found.{result.locked > 0 ? ` The free plan lists 3; upgrade to see the other ${result.locked}.` : ""}</p>
            {result.findings.map((f) => (
              <div key={f.locations[0]?.source + f.last4} className="row">
                <div style={{ minWidth: 0 }}>
                  <b>{f.providerName}</b> <span className="mono">…{f.last4}</span> {f.public && <span>· shipped to browser</span>} {f.hardcoded && <span>· hardcoded</span>}
                  {f.locations.map((l, i) => (<div key={i} className="muted mono" style={{ fontSize: 16.5 }}>{l.source}:{l.line}{l.variable ? ` (${l.variable})` : ""}</div>))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
