"use client";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { ToastHost } from "./ui";
import { DEMO } from "@/lib/demo";

const NAV = [["/app", "Overview"], ["/app/scan", "Scan"], ["/app/keys", "Keys"], ["/app/spend", "Spend"], ["/app/incident", "Incident"], ["/app/settings", "Settings"]].map(([href, label]) => ({ href, label }));
const Logo = () => <span className="mark" aria-hidden="true" />;
/* Light/dark switch: stores only "light" or "dark" in this browser (same key as the public page). */
function ThemeButton() {
  const flip = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("ks-theme", next); } catch {}
  };
  return (
    <button type="button" className="theme-btn" onClick={flip} aria-label="Switch between light and dark">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M10 2a8 8 0 0 1 0 16z" fill="currentColor" /></svg>
    </button>
  );
}
const clerk = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const current = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href)) ? "page" : undefined;
  return (
    <ToastHost>
      {DEMO && <div className="demo">Design preview with sample data. Nothing here is saved.</div>}
      <div className="shell">
        <aside className="side">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><Link className="brand" href="/app"><Logo />KeyShift</Link><ThemeButton /></div>
          {clerk && <OrganizationSwitcher hidePersonal={false} afterSelectOrganizationUrl="/app" afterCreateOrganizationUrl="/app" afterSelectPersonalUrl="/app" />}
          <nav className="nav" aria-label="Main">{NAV.map((n) => <Link key={n.href} href={n.href} aria-current={current(n.href)}>{n.label}</Link>)}</nav>
          <div className="who">{clerk && <UserButton showName />}<span className="muted" style={{ fontSize: 15.5 }}>KeyShift never stores a usable key.</span></div>
        </aside>
        <div style={{ minWidth: 0 }}>
          <div className="topbar"><Link className="brand" href="/app"><Logo />KeyShift</Link><div className="row-btns"><ThemeButton />{clerk && <OrganizationSwitcher hidePersonal={false} afterSelectOrganizationUrl="/app" />}{clerk && <UserButton />}</div></div>
          <nav className="tabs" aria-label="Main">{NAV.map((n) => <Link key={n.href} href={n.href} aria-current={current(n.href)}>{n.label}</Link>)}</nav>
          <main className="main"><div className="page">{children}</div></main>
        </div>
      </div>
    </ToastHost>
  );
}
