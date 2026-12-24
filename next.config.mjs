/** @type {import('next').NextConfig} */

const isProd = process.env.NODE_ENV === "production";

// Fonts are self-hosted by next/font at build time, so no external font host is
// needed. The only outside origins are the ones holding the website's pictures,
// shown on the Website page; everything else is 'self', and no framing at all.
// WEBSITE_IMAGE_HOST is needed only if the picture bucket has its own domain.
const websiteImages = [
  "https://images.unsplash.com",
  "https://*.r2.dev",
  "https://*.r2.cloudflarestorage.com",
  ...(process.env.WEBSITE_IMAGE_HOST ? [`https://${process.env.WEBSITE_IMAGE_HOST}`] : []),
].join(" ");

const csp = [
  "default-src 'self'",
  // Next.js inlines its bootstrap; dev additionally needs eval for Fast Refresh.
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${websiteImages}`,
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
  // pdfkit loads its own data files from disk, so it must not be bundled; the
  // report PDF also reads the brand fonts at run time.
  serverExternalPackages: ["pdfkit"],
  outputFileTracingIncludes: { "/api/reports/pdf": ["./src/assets/fonts/*.woff"] },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
