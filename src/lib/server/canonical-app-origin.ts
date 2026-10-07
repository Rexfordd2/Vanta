import type { NextRequest } from "next/server";

/** Non-sensitive failure codes for origin resolution (safe to log). */
export const ORIGIN_RESOLVE_ERROR = {
  NO_TRUSTED_ORIGIN: "ORIGIN_NO_TRUSTED_ORIGIN",
  INVALID_CANDIDATE: "ORIGIN_INVALID_CANDIDATE",
} as const;

const VERCEL_APP_SUFFIX = ".vercel.app";
const DEFAULT_PROJECT_NAME = "vanta";

/** Parsed origin from NEXT_PUBLIC_APP_URL (scheme + host, no trailing slash). */
export function parseConfiguredAppOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return null;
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

/**
 * Host used only for canonical-enforcement decisions.
 * Prefer nextUrl (platform-normalized) over raw forwarded headers when possible.
 * Never use this alone as a redirect target without validation.
 */
export function resolveRequestHost(request: NextRequest): string {
  // Prefer Next's normalized host (already derived from the deployment edge).
  const nextHost = request.nextUrl.hostname;
  if (nextHost) return nextHost;

  const forwarded = request.headers.get("x-forwarded-host");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.split(":")[0] ?? first;
  }
  return request.headers.get("host")?.split(":")[0] ?? "";
}

export function isLocalDevHost(host: string): boolean {
  const normalized = host.toLowerCase().split(":")[0] ?? host;
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized.endsWith(".localhost")
  );
}

function vercelProjectName(): string {
  const raw = (process.env.VERCEL_PROJECT_NAME ?? DEFAULT_PROJECT_NAME).trim();
  return raw.length > 0 ? raw.toLowerCase() : DEFAULT_PROJECT_NAME;
}

/**
 * True only for hostnames that belong to this Vercel project under *.vercel.app,
 * using a strict suffix (dot boundary) and project-name prefix.
 * Rejects lookalikes such as vercel.app.attacker.com and unrelated projects.
 */
export function isVercelDeploymentHost(host: string): boolean {
  const hostname = host.toLowerCase().split(":")[0] ?? "";
  if (!hostname || hostname.includes("/") || hostname.includes("\\")) {
    return false;
  }
  // IPv4 / IPv6 literals are never trusted deployment hosts.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":")) {
    return false;
  }
  if (!hostname.endsWith(VERCEL_APP_SUFFIX)) return false;
  if (hostname === "vercel.app") return false;
  // Dot-boundary already enforced by suffix starting with ".".
  // Reject nested lookalikes that somehow end with .vercel.app after attacker TLD:
  // e.g. "vercel.app.attacker.com" does not end with ".vercel.app".

  const project = vercelProjectName();
  if (hostname === `${project}.vercel.app`) return true;
  // Deployment / branch / user aliases: vanta-<rest>.vercel.app
  if (hostname.startsWith(`${project}-`)) return true;
  return false;
}

function normalizeEnvHost(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withScheme);
    if (url.username || url.password) return null;
    if (url.port && url.port !== "443" && url.port !== "80") return null;
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Hosts Vercel injects for this deployment (trusted metadata). */
export function getTrustedVercelDeploymentHosts(): string[] {
  const hosts: string[] = [];
  for (const key of [
    "VERCEL_URL",
    "VERCEL_BRANCH_URL",
    "VERCEL_PROJECT_PRODUCTION_URL",
  ] as const) {
    const host = normalizeEnvHost(process.env[key]);
    if (host && !hosts.includes(host)) hosts.push(host);
  }
  const canonical = getCanonicalHost()?.toLowerCase() ?? null;
  if (canonical && !hosts.includes(canonical)) hosts.push(canonical);
  return hosts;
}

function isHttpsOrigin(origin: string): boolean {
  try {
    return new URL(origin).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Exact match against NEXT_PUBLIC_APP_URL when that origin is HTTPS.
 * Used for temporary field tunnels (e.g. trycloudflare) without trusting Host.
 */
function isExactConfiguredHttpsOrigin(origin: string): boolean {
  const configured = parseConfiguredAppOrigin();
  if (!configured || !isHttpsOrigin(configured)) return false;
  try {
    const url = new URL(origin);
    if (url.username || url.password) return false;
    return `${url.protocol}//${url.host}` === configured;
  } catch {
    return false;
  }
}

function isApprovedLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.username || url.password) return false;
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return isLocalDevHost(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Validate a candidate absolute origin for Preview auth redirects.
 * Requires HTTPS + this project's Vercel hostname (or exact deployment metadata match).
 */
export function isTrustedPreviewOrigin(origin: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol !== "https:") return false;
  if (url.port && url.port !== "443") return false;

  const hostname = url.hostname.toLowerCase();
  const trustedMeta = getTrustedVercelDeploymentHosts();
  if (trustedMeta.includes(hostname)) return true;
  return isVercelDeploymentHost(hostname);
}

/**
 * Resolve deployment origin from Vercel env metadata (no request object).
 * Prefer VERCEL_URL, then VERCEL_BRANCH_URL.
 */
export function resolveTrustedVercelDeploymentOrigin(): string | null {
  for (const key of ["VERCEL_URL", "VERCEL_BRANCH_URL"] as const) {
    const host = normalizeEnvHost(process.env[key]);
    if (!host) continue;
    if (!isVercelDeploymentHost(host) && host !== getCanonicalHost()?.toLowerCase()) {
      continue;
    }
    return `https://${host}`;
  }
  return null;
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

/**
 * Prefer configured app origin for production email/canonical redirects.
 * In Preview, never force NEXT_PUBLIC_APP_URL (beta) onto the deployment.
 */
export function resolveRedirectOrigin(fallbackOrigin: string): string {
  if (process.env.VERCEL_ENV === "preview") {
    if (isTrustedPreviewOrigin(fallbackOrigin)) return fallbackOrigin;
    const deployment = resolveTrustedVercelDeploymentOrigin();
    if (deployment) return deployment;
    if (isApprovedLocalOrigin(fallbackOrigin)) return fallbackOrigin;
    console.error(`[origin] ${ORIGIN_RESOLVE_ERROR.NO_TRUSTED_ORIGIN}`);
    return "http://127.0.0.1";
  }

  if (shouldUseCanonicalAbsoluteRedirects()) {
    return parseConfiguredAppOrigin() ?? "http://127.0.0.1";
  }

  if (isApprovedLocalOrigin(fallbackOrigin)) return fallbackOrigin;
  return parseConfiguredAppOrigin() ?? fallbackOrigin;
}

/**
 * Central trusted-origin resolver for application-owned auth redirects.
 *
 * Production → canonical NEXT_PUBLIC_APP_URL (never attacker Host).
 * Preview → validated request deployment origin, else VERCEL_URL / VERCEL_BRANCH_URL.
 * Development/test → localhost / 127.0.0.1 only (or configured local origin).
 */
export function resolveRequestOrigin(request: NextRequest | Request): string {
  const vercelEnv = process.env.VERCEL_ENV;
  const requestOrigin = getRequestOriginCandidate(request);

  if (vercelEnv === "preview") {
    // 1) Request origin when it is a trusted Vercel host for this project.
    //    Do not accept arbitrary Host / X-Forwarded-Host: validate hostname.
    if (isTrustedPreviewOrigin(requestOrigin)) {
      // Prefer exact match to Vercel deployment metadata when available.
      const metaHosts = getTrustedVercelDeploymentHosts();
      const reqHost = hostnameOf(requestOrigin);
      if (metaHosts.length === 0 || (reqHost && metaHosts.includes(reqHost))) {
        return requestOrigin;
      }
      // Spoofed host that happens to look like a Vercel project host but does
      // not match this deployment — fall through to env metadata.
    }

    // 2–3) VERCEL_URL then VERCEL_BRANCH_URL
    const fromEnv = resolveTrustedVercelDeploymentOrigin();
    if (fromEnv) return fromEnv;

    console.error(`[origin] ${ORIGIN_RESOLVE_ERROR.NO_TRUSTED_ORIGIN}`);
    // Fail closed to a non-attacker local sink rather than honoring spoofed Host.
    return "http://127.0.0.1";
  }

  if (vercelEnv === "production" || shouldUseCanonicalAbsoluteRedirects()) {
    const canonical = parseConfiguredAppOrigin();
    if (canonical) return canonical;
    console.error(`[origin] ${ORIGIN_RESOLVE_ERROR.NO_TRUSTED_ORIGIN}`);
    // Do not fall back to request Host in production.
    return "http://127.0.0.1";
  }

  // Development / test
  if (isApprovedLocalOrigin(requestOrigin)) {
    return requestOrigin;
  }

  const configured = parseConfiguredAppOrigin();
  if (configured && isApprovedLocalOrigin(configured)) {
    return configured;
  }

  if (configured && isHttpsOrigin(configured) && isVercelDeploymentHost(new URL(configured).hostname)) {
    // Local tooling pointed at a configured deploy origin.
    return configured;
  }

  // Temporary field/HTTPS tunnels: trust only the exact configured origin,
  // never an arbitrary Host header.
  if (isExactConfiguredHttpsOrigin(requestOrigin)) {
    return requestOrigin;
  }

  console.error(`[origin] ${ORIGIN_RESOLVE_ERROR.NO_TRUSTED_ORIGIN}`);
  return "http://127.0.0.1";
}

function getRequestOriginCandidate(request: NextRequest | Request): string {
  if ("nextUrl" in request && request.nextUrl?.origin) {
    return request.nextUrl.origin;
  }
  try {
    return new URL(request.url).origin;
  } catch {
    return "";
  }
}

function hostnameOf(origin: string): string | null {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Build an absolute app URL for server redirects when canonical origin is configured. */
export function buildCanonicalAbsoluteUrl(pathAndSearch: string): string {
  const origin = parseConfiguredAppOrigin();
  const path = pathAndSearch.startsWith("/") ? pathAndSearch : `/${pathAndSearch}`;
  return origin ? `${origin}${path}` : path;
}

/**
 * Origin used in outbound auth emails (password reset, invite).
 * Preview: current trusted deployment origin (so links return to Preview).
 * Production: canonical NEXT_PUBLIC_APP_URL.
 */
export function resolveAuthEmailOrigin(request?: NextRequest | Request | null): string | null {
  if (process.env.VERCEL_ENV === "preview") {
    if (request) {
      try {
        const origin =
          "nextUrl" in request
            ? request.nextUrl.origin
            : new URL(request.url).origin;
        if (isTrustedPreviewOrigin(origin)) return origin;
      } catch {
        // continue to env fallback
      }
    }
    return resolveTrustedVercelDeploymentOrigin();
  }

  return parseConfiguredAppOrigin();
}
