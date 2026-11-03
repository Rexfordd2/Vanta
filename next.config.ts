import type { NextConfig } from "next";
import path from "path";
import { fileURLToPath } from "url";

/** App root — avoids Next picking a parent folder when another lockfile exists (e.g. user home). */
const appRoot = path.dirname(fileURLToPath(import.meta.url));

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=(), payment=(self)",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // unsafe-eval retained for Next.js / existing app; wasm-unsafe-eval for MediaPipe WASM compile.
      // Clerk Development loads clerk-js and the bot-challenge frame from its own hosts.
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://*.clerk.accounts.dev https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: https:",
      "font-src 'self' data: https://*.clerk.accounts.dev",
      "connect-src 'self' https: wss:",
      // Same-origin MediaPipe WASM glue may spawn blob workers; keep narrow (no CDN).
      "worker-src 'self' blob:",
      "frame-src 'self' https://*.clerk.accounts.dev https://challenges.cloudflare.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  typedRoutes: true,
  outputFileTracingRoot: appRoot,
  poweredByHeader: false,
  /**
   * Option A — disable Next.js image optimization (Sharp runtime path).
   * Vanta does not use next/image; athlete media is private video via signed
   * URLs. Empty remotePatterns / domains prevent arbitrary remote fetches if
   * optimization were re-enabled without an explicit allowlist review.
   */
  images: {
    unoptimized: true,
    remotePatterns: [],
    dangerouslyAllowSVG: false,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'none'; script-src 'none'; sandbox;",
  },
  async headers() {
    return [
      {
        source: "/invite",
        headers: [
          ...securityHeaders.filter((h) => h.key !== "Referrer-Policy"),
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/invite/:path*",
        headers: [
          ...securityHeaders.filter((h) => h.key !== "Referrer-Policy"),
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
