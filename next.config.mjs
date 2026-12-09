const isDev = process.env.NODE_ENV !== "production";

/**
 * Content-Security-Policy.
 *
 * Not a strict nonce-based CSP, on purpose:
 * - Next.js App Router emits inline bootstrap/flight scripts. Without
 *   'unsafe-inline' they need a per-request nonce, which must be generated in
 *   middleware and forces every page to dynamic rendering (no static/ISR, no CDN
 *   caching). src/middleware.ts today is only the next-auth matcher for
 *   /dashboard, /admin, /jobs/new; widening it to every route to set nonces is a
 *   larger change than a header pass.
 * - The app uses inline `style={}` attributes and TipTap injects a <style> tag,
 *   so style-src needs 'unsafe-inline' regardless.
 * Consequence: script-src 'unsafe-inline' also permits inline event handlers, so
 * this CSP does NOT stop an HTML-injection XSS. It does block third-party script
 * origins, plugins, <base> hijacking, off-site form posts and framing.
 *
 * img-src allows any https: origin because suppliers/admins enter arbitrary
 * product image URLs rendered with plain <img>. Tighten once those are proxied
 * through next/image or uploads only.
 * JSON-LD (<script type="application/ld+json">) is not executed, so it is not
 * affected by script-src.
 */
const csp = [
  "default-src 'self'",
  "img-src 'self' data: blob: https:",
  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // No upgrade-insecure-requests: it rewrites same-origin fetches to https, which
  // breaks client navigation on any plain-http host (e.g. local `next start`).
  // HSTS below covers the real https domain; every asset is same-origin or https.
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()",
  },
  // Browsers ignore HSTS over plain HTTP, but keep it out of local dev anyway.
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default nextConfig;
