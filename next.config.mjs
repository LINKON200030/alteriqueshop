/** @type {import('next').NextConfig} */

const isProd = process.env.NODE_ENV === "production";

// Fonts are self-hosted by next/font at build time, so no external font host is
// needed. Nothing in the app calls a third-party origin, which lets the policy
// stay tight: 'self' everywhere, and no framing at all.
const csp = [
  "default-src 'self'",
  // Next.js inlines its bootstrap; dev additionally needs eval for Fast Refresh.
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // the dev server talks to itself over websockets for hot reload
  `connect-src 'self'${isProd ? "" : " ws: wss:"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // The shop system is private; keep it out of search results entirely.
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

// HSTS only once deployed over HTTPS — switching it on for a local HTTP till
// would pin the browser to https://localhost and break the machine.
if (isProd) {
  securityHeaders.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
}

const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
