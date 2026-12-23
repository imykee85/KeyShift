"use client";
import { ErrorNote, useApi } from "@/components/ui";

interface M { asOf: string; workspaces: number; activated: number; rotations30: number; incidents30: number; capsVerified: number; plans: Record<string, number>; optInScans30: number; leakCorpus: number; leakCorpusWeek: number; week4: { cohort: number; active: number } }

export default function Admin() {
  const { data, error } = useApi<M>("/api/admin/metrics");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const paid = (data.plans.startup ?? 0) + (data.plans.growth ?? 0);
  const rows: [string, string | number, string][] = [
    ["Workspaces", data.workspaces, "signed up"], ["Activated", data.activated, "tracked at least one key"],
    ["Paying", paid, `${data.plans.startup ?? 0} Startup, ${data.plans.growth ?? 0} Growth`], ["Free → paid", data.workspaces ? `${Math.round((paid / data.workspaces) * 100)}%` : "–", "of all workspaces"],
    ["Rotations", data.rotations30, "last 30 days"], ["Incidents declared", data.incidents30, "last 30 days"], ["Caps verified", data.capsVerified, "by a runner in the last 7 days"],
    ["Week-4 retention", data.week4.cohort ? `${data.week4.active}/${data.week4.cohort}` : "no cohort yet", "workspaces 4–5 weeks old active this week"],
    ["Opt-in scan counts", data.optInScans30, "last 30 days (only visitors who ticked the box)"], ["Leak list", data.leakCorpus, `hashes, +${data.leakCorpusWeek} this week`],
  ];
  return (
    <>
      <div className="head"><div><h1>Traction</h1><p>Counted from the database as of {new Date(data.asOf).toLocaleString()}. Use these, never estimates, in the pitch.</p></div></div>
      <section className="panel tbl"><table><tbody>{rows.map(([a, b, c]) => <tr key={a}><td><b>{a}</b></td><td className="num" style={{ fontSize: 18 }}>{b}</td><td className="muted">{c}</td></tr>)}</tbody></table></section>
      <p className="muted" style={{ fontSize: 14.5 }}>Visitors and referrers: Vercel project → Observability (aggregated request logs; the scanner page has no analytics by design). Sign-ups: the Clerk dashboard.</p>
    </>
  );
}
