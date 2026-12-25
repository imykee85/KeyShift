import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";

const archivo = localFont({ src: "./fonts/archivo.woff2", variable: "--font-archivo", weight: "100 900", display: "swap", declarations: [{ prop: "font-stretch", value: "62% 125%" }] });
const mono = localFont({ src: "./fonts/jetbrains-mono.woff2", variable: "--font-mono", weight: "100 800", display: "swap" });

export const metadata: Metadata = {
  title: { default: "KeyShift", template: "%s · KeyShift" },
  description: "Every AI key you run, tracked by fingerprint, rotated on schedule, watched for spend spikes. KeyShift never stores a usable key.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://usekeyshift.dev"),
  icons: { icon: "/icon.png?v=3", apple: "/apple-touch-icon.png" },
  // Links to the app and sign-in preview with the same picture of the homepage hero (scripts/make-og.mjs).
  openGraph: { title: "KeyShift", description: "Find every AI key. Fix the risky ones first. Zero custody.", siteName: "KeyShift", images: [{ url: "/og.png?v=6", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", images: ["/og.png?v=6"] },
};

// Every device gets the desktop layout, phones included (owner 2026-12-23). Pinch zoom stays available.
export const viewport: Viewport = { width: 920, initialScale: undefined, viewportFit: "cover" };

// Applies the saved light/dark choice before the first paint, so the page never flashes the wrong theme.
const THEME = `try{var t=localStorage.getItem("ks-theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}`;
const enabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
// Sign-in, the workspace switcher and the account menu wear the app's own colours and type, in both themes.
const appearance = { variables: { colorPrimary: "var(--ink)", colorPrimaryForeground: "var(--bg)", colorBackground: "var(--bg)", colorForeground: "var(--ink)", colorMutedForeground: "var(--muted)", colorInput: "var(--bg)", colorInputForeground: "var(--ink)", colorNeutral: "var(--ink)", colorDanger: "var(--crit)", borderRadius: "9px", fontFamily: "var(--f)" } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const page = (
    <html lang="en" className={`${archivo.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body>{children}</body>
    </html>
  );
  return enabled ? <ClerkProvider appearance={appearance} afterSignOutUrl="/" signInFallbackRedirectUrl="/app" signUpFallbackRedirectUrl="/app/scan">{page}</ClerkProvider> : page;
}
