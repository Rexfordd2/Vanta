import type { NextRequest } from "next/server";

/** Parsed origin from NEXT_PUBLIC_APP_URL (scheme + host, no trailing slash). */
export function parseConfiguredAppOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

export function getCanonicalHost(): string | null {
  const origin = parseConfiguredAppOrigin();
  if (!origin) return null;
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

export function resolveRequestHost(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-host");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.split(":")[0] ?? first;
  }
  return request.nextUrl.host;
}

export function isLocalDevHost(host: string): boolean {
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".localhost")
  );
}

/** Per-deployment Vercel host (e.g. vanta-abc123-team.vercel.app). */
export function isVercelDeploymentHost(host: string): boolean {
  return host.endsWith(".vercel.app");
}

/**
 * Production beta: redirect stale deployment hosts to NEXT_PUBLIC_APP_URL.
 * Skips demo mode, preview deploys, and local development.
 */
export function shouldEnforceCanonicalHost(requestHost: string): boolean {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") return false;
  if (process.env.VERCEL_ENV === "preview") return false;
  if (isLocalDevHost(requestHost)) return false;

  const canonicalHost = getCanonicalHost();
  if (!canonicalHost) return false;
  if (requestHost === canonicalHost) return false;

  const isProduction =
    process.env.VERCEL_ENV === "production" ||
    (process.env.NODE_ENV === "production" && Boolean(process.env.VERCEL));

  if (!isProduction) return false;

  return isVercelDeploymentHost(requestHost) || requestHost !== canonicalHost;
}

export function buildCanonicalRedirectUrl(request: NextRequest): URL | null {
  const origin = parseConfiguredAppOrigin();
  if (!origin) return null;
  return new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, origin);
}

/** Prefer configured app origin for server-side redirects; fall back to request origin. */
export function resolveRedirectOrigin(fallbackOrigin: string): string {
  return parseConfiguredAppOrigin() ?? fallbackOrigin;
}

export function resolveRequestOrigin(request: NextRequest): string {
  return parseConfiguredAppOrigin() ?? request.nextUrl.origin;
}

/** Build an absolute app URL for server redirects when canonical origin is configured. */
export function buildCanonicalAbsoluteUrl(pathAndSearch: string): string {
  const origin = parseConfiguredAppOrigin();
  const path = pathAndSearch.startsWith("/") ? pathAndSearch : `/${pathAndSearch}`;
  return origin ? `${origin}${path}` : path;
}

/** Use canonical absolute redirects in production when NEXT_PUBLIC_APP_URL is set. */
export function shouldUseCanonicalAbsoluteRedirects(): boolean {
  if (!parseConfiguredAppOrigin()) return false;
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") return false;
  if (process.env.VERCEL_ENV === "preview") return false;
  return (
    process.env.VERCEL_ENV === "production" ||
    (process.env.NODE_ENV === "production" && Boolean(process.env.VERCEL))
  );
}
