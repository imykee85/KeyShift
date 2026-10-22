"use client";
import { useState } from "react";
import type { KeyView } from "@/lib/types";
import { fmtUsd } from "./ui";

const LABEL = { verified: "Verified cap", declared: "Declared cap", unknown: "Unknown", none: "No cap" } as const;

/** Cap state with provenance and age. Verified only comes from the runner; people can declare a cap, say there is none, or reset to unknown. */
export default function CapEditor({ k, onSave }: { k: KeyView; onSave: (b: Record<string, unknown>) => void }) {
  const [state, setState] = useState<"declared" | "none" | "unknown">(k.cap === "verified" ? "declared" : k.cap);
  const [usd, setUsd] = useState(k.capUsd != null ? String(k.capUsd) : k.suggestedCap ? String(k.suggestedCap) : "");
  const [period, setPeriod] = useState(k.capPeriod ?? "monthly");
  const cls = k.cap === "verified" ? "ok" : k.cap === "declared" ? "warn" : "crit";
  const age = k.capCheckedAt ? Math.floor((Date.now() - Date.parse(k.capCheckedAt)) / 86_400_000) : null;
  return (
    <div className="field" style={{ gap: 8 }}>
      <span>Spend cap at the provider</span>
      <div className="row-btns"><span className={`pill ${cls}`}>{LABEL[k.cap]}{k.capUsd != null && k.cap !== "unknown" && k.cap !== "none" ? ` · ${fmtUsd(k.capUsd)} ${k.capPeriod}` : ""}</span>
        {age !== null && <span className="muted" style={{ fontSize: 12.5 }}>{k.cap === "verified" ? `read by the runner ${age} day${age === 1 ? "" : "s"} ago` : k.cap === "declared" ? `confirmed ${age} day${age === 1 ? "" : "s"} ago · asks again after 30` : ""}</span>}</div>
      <div className="row-btns" style={{ flexWrap: "nowrap" }}>
        <select value={state} onChange={(e) => setState(e.target.value as typeof state)} aria-label="Cap state" style={{ width: "auto" }}><option value="declared">A cap is set</option><option value="none">No cap</option><option value="unknown">Don't know</option></select>
        {state === "declared" && <><input inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} placeholder="200" aria-label="Cap in dollars" style={{ width: 100 }} /><select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Cap period" style={{ width: "auto" }}><option value="monthly">a month</option><option value="daily">a day</option><option value="total">in total</option></select></>}
        <button className="small" onClick={() => onSave(state === "declared" ? { cap: state, capUsd: Number(usd), capPeriod: period } : { cap: state })}>{k.cap === "declared" && state === "declared" ? "Confirm" : "Save"}</button>
      </div>
      {k.suggestedCap && <span className="muted" style={{ fontSize: 12.5 }}>Suggested: {fmtUsd(k.suggestedCap)} a month (1.5 × your 95th-percentile day × 30). A suggestion, not a rule.</span>}
    </div>
  );
}
