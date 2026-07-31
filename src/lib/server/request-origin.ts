/**
 * Same-origin / CSRF-style checks for cookie-authenticated mutating API routes.
 * Server Actions already benefit from Next.js action origin checks; these helpers
 * cover explicit Route Handlers (invite, checkout, analyze).
 */

import {
  isTrustedPreviewOrigin,
  parseConfiguredAppOrigin,
  isLocalDevHost,
} from "@/lib/server/canonical-app-origin";

function parseOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}`.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Returns true when Origin (preferred) or Referer matches the configured app
 * origin, a trusted Preview deployment origin, or approved local origins.
 * Rejects cross-site browser POSTs with a mismatched Origin.
 */
export function isTrustedMutatingOrigin(request: Request): boolean {
  const configured = parseConfiguredAppOrigin()?.toLowerCase() ?? null;
  const origin = parseOrigin(request.headers.get("origin"));
  const referer = parseOrigin(request.headers.get("referer"));

  // Non-browser clients often omit Origin; allow when no Origin/Referer present.
  if (!origin && !referer) {
    return true;
  }

  const candidate = origin ?? referer;
  if (!candidate) return false;

  if (configured && candidate === configured) {
    return true;
  }

  // Preview deployments: allow this project's trusted Vercel origins even when
  // NEXT_PUBLIC_APP_URL points at the canonical beta alias.
  if (process.env.VERCEL_ENV === "preview" && isTrustedPreviewOrigin(candidate)) {
    return true;
  }

  try {
    const host = new URL(candidate).hostname;
    if (
      (process.env.NODE_ENV !== "production" || !process.env.VERCEL) &&
      isLocalDevHost(host) &&
      (candidate.startsWith("http://localhost:") ||
        candidate.startsWith("http://127.0.0.1:") ||
        candidate.startsWith("https://localhost:") ||
        candidate.startsWith("https://127.0.0.1:"))
    ) {
      return !configured;
    }
  } catch {
    return false;
  }

  // Local / preview without NEXT_PUBLIC_APP_URL: allow localhost origins only.
  if (!configured) {
    return (
      candidate.startsWith("http://localhost:") ||
      candidate.startsWith("http://127.0.0.1:")
    );
  }

  return false;
}

export function untrustedOriginResponse(): Response {
  return Response.json(
    { error: "Request origin is not allowed." },
    { status: 403 }
  );
}
