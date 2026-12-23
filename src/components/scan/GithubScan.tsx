"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError, ErrorNote, useApi, useToast } from "@/components/ui";
import LiveCheckToggle from "@/components/LiveCheckToggle";
import { KeyGlyph } from "@/components/KeyArt";

interface Repo { fullName: string; defaultBranch: string; private: boolean }
interface Account { installationId: string; account: string; repos: Repo[]; error?: string }
interface Loc { source: string; variable: string | null; line: number; inHistory?: boolean; commitSha?: string; committedAt?: string }
interface Finding { id: string | null; provider: string; providerName: string; fingerprint: string; prefix: string | null; last4: string; locations: Loc[]; public: boolean; hardcoded: boolean; committed: boolean; publicRepo: boolean; live: "live" | "dead" | null }
interface Result { repo: string; files: number; commits: number; complete: boolean; notes: string[]; private: boolean; findings: Finding[]; total: number; locked: number; added: number; liveCheck: boolean }
interface Watched { fullName: string; installationId: string; isPrivate: boolean; files: number; commits: number; complete: boolean; found: number; lastScanAt: string | null; lastPushAt: string | null; lastError: string | null }

export function ago(iso: string | null) {
  if (!iso) return "not yet";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString();
}
const BACK: Record<string, string> = { denied: "GitHub could not confirm that connection is yours, so it was not added. Press Connect GitHub and finish in the same browser.", restart: "That GitHub link had expired. Press Connect GitHub to start again." };
const n = (x: number, w: string) => `${x.toLocaleString("en-US")} ${w}${x === 1 ? "" : "s"}`;

/** Read-only repo scan. What it finds is tracked, and the repo is checked again as it changes. */
export default function GithubScan() {
  const toast = useToast();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const watch = useApi<{ onPush: boolean; repos: Watched[] }>("/api/github/watch");
  const [pick, setPick] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState<ApiError | string | null>(null);

  useEffect(() => {
    api<{ accounts: Account[] }>("/api/github/repos").then((r) => setAccounts(r.accounts)).catch((e) => { setErr(e); setAccounts([]); });
    const q = new URLSearchParams(location.search).get("github");
    if (q && BACK[q]) setErr(BACK[q]);
  }, []);
  const repos = (accounts ?? []).flatMap((a) => a.repos.map((r) => ({ ...r, installationId: a.installationId })));

  async function scan(installationId: string, fullName: string) {
    if (!installationId || !fullName) return;
    setBusy(fullName); setErr(null); setResult(null);
    try { setResult(await api<Result>("/api/github/scan", { body: { installationId, fullName } })); await watch.reload(); }
    catch (e) { setErr(e instanceof ApiError ? e : "Could not scan that repo. Try again."); }
    finally { setBusy(""); }
  }
  async function stop(fullName: string) {
    try { await api("/api/github/watch", { method: "DELETE", body: { fullName } }); toast("Stopped watching. Tracked keys stay in your inventory."); await watch.reload(); } catch (e) { setErr(e as ApiError); }
  }

  return (
    <section className="panel" id="github">
      <div className="panel-h"><div><h2>Scan a GitHub repo</h2><p className="muted">Checks every file and the recent commit history, with read-only access to the repos you choose. Keys it finds are tracked here. Source is read and dropped; only fingerprints are kept.</p></div></div>
      <div style={{ padding: "4px 0 8px", display: "grid", gap: 14 }}>
        {accounts === null && <p className="muted">Loading…</p>}
        {accounts?.length === 0 && <div><a className="btn primary" href="/api/github/install">Connect GitHub</a></div>}
        {!!accounts?.length && (
          <>
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Repo to scan">
              <option value="">Choose a repo…</option>
              {repos.map((r) => <option key={`${r.installationId}|${r.fullName}`} value={`${r.installationId}|${r.fullName}`}>{r.fullName}{r.private ? " (private)" : " (public)"}</option>)}
            </select>
            <div className="row-btns">
              <button type="button" className="primary" onClick={() => { const [i, f] = pick.split("|"); scan(i, f); }} disabled={!pick || !!busy}>{busy ? "Reading files and history…" : "Scan and track"}</button>
              <a className="btn" href="/api/github/install">Add more repos</a>
            </div>
            <LiveCheckToggle />
            {accounts.filter((a) => a.error).map((a) => <p key={a.installationId} className="muted">{a.account}: {a.error}</p>)}
          </>
        )}
        {err && <ErrorNote error={err} />}
        {result && (
          <div aria-live="polite">
            <p><b>{result.repo}:</b> checked {n(result.files, "file")} and {n(result.commits, "commit")}. {result.total ? `${n(result.total, "key")} found${result.added ? `, ${result.added} newly tracked` : ""}.` : "No keys found."}</p>
            {result.liveCheck && result.findings.some((f) => !f.live && f.provider !== "google") && <p className="muted">Where no test result is shown, the provider gave no clear answer, has no free way to check, or today's limit was reached.</p>}
            {result.notes.map((x) => <p key={x} className="muted">{x}</p>)}
            <div className="list">{result.findings.map((f) => (
              <div key={f.fingerprint} className={`item ${f.live !== "dead" && (f.publicRepo || f.public || f.live === "live") ? "is-hot" : ""}`} style={{ gridTemplateColumns: "104px minmax(0,1fr) auto" }}>
                <KeyGlyph seed={f.fingerprint} />
                <div style={{ minWidth: 0 }}>
                  <div className="iname">{f.locations[0]?.variable ?? f.providerName}</div>
                  <div className="imeta"><span>{f.providerName}</span><span className="mono">{(f.prefix ?? "") + "…" + f.last4}</span></div>
                  {f.locations.slice(0, 5).map((l, i) => <div key={i} className="imeta"><span className="mono">{l.source.slice(result.repo.length + 1)}{l.line ? `:${l.line}` : ""}</span>{l.commitSha && <a href={`https://github.com/${result.repo}/commit/${l.commitSha}`} target="_blank" rel="noreferrer">commit {l.commitSha.slice(0, 7)}{l.committedAt ? `, ${new Date(l.committedAt).toLocaleDateString()}` : ""}</a>}{l.inHistory && <span>deleted from the files, still in history</span>}</div>)}
                  {f.id && <div className="imeta"><Link href={`/app/keys/${f.id}`}>Open the rotation steps</Link></div>}
                </div>
                <div className="row-btns">{f.live === "live" && <span className="pill crit">Still works</span>}{f.live === "dead" && <span className="pill">No longer works</span>}{f.public && <span className="pill crit">In the browser</span>}{f.publicRepo ? <span className="pill crit">Public repo</span> : f.committed ? <span className="pill warn">In git</span> : <span className="pill">Meant to be public</span>}</div>
              </div>
            ))}</div>
            {result.locked > 0 && <div className="notice info"><span>{n(result.locked, "more key")} found. The free plan tracks 3.</span><a className="btn primary small" href="/app/settings#plan">Upgrade</a></div>}
          </div>
        )}
        {!!watch.data?.repos.length && (
          <div>
            <h3>Watching</h3>
            <p className="muted">{watch.data.onPush ? "Checked on every push, and once a day." : "Checked once a day."} You get an alert when a new key appears.</p>
            <div className="list">{watch.data.repos.map((r) => (
              <div key={r.fullName} className="item two">
                <div style={{ minWidth: 0 }}><b>{r.fullName}</b><div className="imeta"><span>{r.isPrivate ? "private" : "public"}</span><span>checked {ago(r.lastScanAt)}</span><span>{n(r.found, "key")} found</span>{r.lastError && <span className="pill warn">{r.lastError}</span>}</div></div>
                <div className="row-btns"><button className="small" disabled={!!busy} onClick={() => scan(r.installationId, r.fullName)}>{busy === r.fullName ? "Checking…" : "Check now"}</button><button className="small" onClick={() => stop(r.fullName)}>Stop</button></div>
              </div>
            ))}</div>
          </div>
        )}
      </div>
    </section>
  );
}
