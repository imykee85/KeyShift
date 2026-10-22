import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Keyshift", template: "%s · Keyshift" },
  description: "Every AI key you run, tracked by fingerprint, rotated on schedule, watched for spend spikes. Keyshift never stores a usable key.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://usekeyshift.com"),
  icons: { icon: "/favicon.svg" },
};

// Applies the saved light/dark choice before the first paint, so the page never flashes the wrong theme.
const THEME = `try{var t=localStorage.getItem("ks-theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}`;
const enabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const page = (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body>{children}</body>
    </html>
  );
  return enabled ? <ClerkProvider afterSignOutUrl="/" signInFallbackRedirectUrl="/app" signUpFallbackRedirectUrl="/app/scan">{page}</ClerkProvider> : page;
}
