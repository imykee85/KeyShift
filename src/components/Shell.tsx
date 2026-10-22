"use client";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { ToastHost } from "./ui";

const I = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const NAV = [
  { href: "/app", label: "Overview", icon: I("M3 12h4l3 8 4-16 3 8h4") },
  { href: "/app/scan", label: "Scan", icon: I("M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M4 12h16") },
  { href: "/app/keys", label: "Keys", icon: I("M14 10a4 4 0 1 0-1.2 2.8L20 20M17 17l2-2") },
  { href: "/app/spend", label: "Spend", icon: I("M4 19V5M4 19h16M8 15l3-4 3 2 5-6") },
  { href: "/app/incident", label: "Incident", icon: I("M12 3 2 20h20L12 3zM12 10v4M12 17h.01") },
  { href: "/app/settings", label: "Settings", icon: I("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4") },
];
const Logo = () => <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2 4 7v8.5C4 23 9.2 28.7 16 30c6.8-1.3 12-7 12-14.5V7L16 2z" style={{ fill: "var(--ink)" }} /><circle cx="13" cy="15.5" r="3.6" fill="none" style={{ stroke: "var(--bg)" }} strokeWidth="2.2" /><path d="M16.4 15.5H22M19.5 15.5v3" style={{ stroke: "var(--bg)" }} strokeWidth="2.2" strokeLinecap="round" /></svg>;
/* Sun/moon switch: stores only "light" or "dark" in this browser (same key as the public page). */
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
      <svg className="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
      <svg className="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></svg>
    </button>
  );
}
const clerk = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const current = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href)) ? "page" : undefined;
  return (
    <ToastHost>
      <div className="shell">
        <aside className="side">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><Link className="brand" href="/app"><Logo />keyshift</Link><ThemeButton /></div>
          {clerk && <OrganizationSwitcher hidePersonal={false} afterSelectOrganizationUrl="/app" afterCreateOrganizationUrl="/app" afterSelectPersonalUrl="/app" />}
          <nav className="nav" aria-label="Main">{NAV.map((n) => <Link key={n.href} href={n.href} aria-current={current(n.href)}>{n.icon}{n.label}</Link>)}</nav>
          <div className="who">{clerk && <UserButton showName />}<span className="muted" style={{ fontSize: 12 }}>Keyshift never stores a usable key.</span></div>
        </aside>
        <div style={{ minWidth: 0 }}>
          <div className="topbar"><Link className="brand" href="/app"><Logo />keyshift</Link><div className="row-btns"><ThemeButton />{clerk && <OrganizationSwitcher hidePersonal={false} afterSelectOrganizationUrl="/app" />}{clerk && <UserButton />}</div></div>
          <nav className="tabs" aria-label="Main">{NAV.map((n) => <Link key={n.href} href={n.href} aria-current={current(n.href)}>{n.label}</Link>)}</nav>
          <main className="main"><div className="page">{children}</div></main>
        </div>
      </div>
    </ToastHost>
  );
}
