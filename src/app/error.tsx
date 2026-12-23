"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main style={{ padding: 40, display: "grid", gap: 16, justifyItems: "start" }}><h1>Something went wrong.</h1><p className="muted">Your data is safe. Try again, or go back to the overview.</p><div className="row-btns"><button className="primary" onClick={reset}>Try again</button><a className="btn" href="/app">Overview</a></div></main>;
}
