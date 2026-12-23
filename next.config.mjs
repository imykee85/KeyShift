// The scanner is a static file served at "/" with a policy that forbids every network request. The app pages get the usual hardening headers.
const SCANNER_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src https://usekeyshift.dev; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const STATIC_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const common = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'" }, // pages below replace this with a stricter one
];

// Preview deployments without sign-in keys show the app on built-in sample data. Never on Production.
const demo = process.env.KS_DEMO === "1" || (process.env.VERCEL_ENV === "preview" && !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

export default {
  env: { NEXT_PUBLIC_DEMO: demo ? "1" : "" },
  poweredByHeader: false,
  images: { unoptimized: true },
  async rewrites() {
    return { beforeFiles: [{ source: "/keyshift-:v(\\d+).tgz", destination: "/keyshift.tgz" }, // npx never refreshes an address it has seen: raise the number in AgentsPanel when agents need a new version
                           { source: "/", destination: "/scanner.html" }, { source: "/privacy", destination: "/privacy.html" }, { source: "/terms", destination: "/terms.html" }] };
  },
  async headers() {
    return [
      { source: "/:path*", headers: common },
      { source: "/", headers: [{ key: "Content-Security-Policy", value: SCANNER_CSP }] },
      { source: "/scanner.html", headers: [{ key: "Content-Security-Policy", value: SCANNER_CSP }] },
      { source: "/:page(privacy|terms|404)", headers: [{ key: "Content-Security-Policy", value: STATIC_CSP }] },
      { source: "/:page(privacy|terms|404).html", headers: [{ key: "Content-Security-Policy", value: STATIC_CSP }] },
    ];
  },
};
