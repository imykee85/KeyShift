// Incident status text (5.6) and Slack digest (5.7).
export function incidentStatus(o: { host: string; done: number; total: number; remaining: string[]; date?: Date }) {
  const d = (o.date ?? new Date()).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const rest = o.remaining.length ? ` Remaining: ${o.remaining.join(", ")}.` : " All rotated.";
  return `Incident update (${d}): ${o.host} reported unauthorised access to stored environment variables. We're rotating every secret held there. Progress: ${o.done}/${o.total} rotated.${rest}`;
}

export interface DigestItem { severity: "critical" | "warn"; label: string; last4: string; text: string }
export function digestText(o: { date: Date; toRotate: number; spikes: number; exposed: number; items: DigestItem[]; appUrl: string }) {
  const d = o.date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const lines = [`*KeyShift weekly · ${d}*`, `${o.toRotate} to rotate · ${o.spikes} spend spike${o.spikes === 1 ? "" : "s"} · ${o.exposed} exposed`, ""];
  for (const i of o.items.slice(0, 15)) lines.push(`${i.severity === "critical" ? "🔴" : "🟡"} ${i.label}${i.last4 ? ` (…${i.last4})` : ""}: ${i.text}`);
  if (!o.items.length) lines.push("✅ Nothing needs attention this week.");
  lines.push("", `<${o.appUrl}/app|Open KeyShift>`);
  return lines.join("\n");
}
export const money = (n: number) => "$" + (n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2));
