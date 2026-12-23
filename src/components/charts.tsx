// Small charts for the dashboard. Colours come from the theme tokens so light and dark both work.

/** Horizontal bars, longest first. */
export function HBars({ rows, empty = "Nothing to show yet." }: { rows: { label: string; value: number; note?: string }[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted" style={{ fontSize: 15.5 }}>{empty}</p>;
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.label} className="hbar"><span>{r.label}</span><div><i style={{ width: `${Math.max(6, (r.value / max) * 100)}%` }} /></div><b>{r.note ?? r.value}</b></div>
      ))}
    </div>
  );
}

/** A stacked bar with its counts underneath. */
export function StackBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div>
      <div className="stackbar" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>{total > 0 ? parts.filter((p) => p.value > 0).map((p) => (<i key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)) : <i style={{ width: "100%", background: "var(--sunk)" }} />}</div>
      <ul className="legend">{parts.map((p) => (<li key={p.label}><i style={{ background: p.color }} />{p.label}<b>{p.value}</b></li>))}</ul>
    </div>
  );
}
