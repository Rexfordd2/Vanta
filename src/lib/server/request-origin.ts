/**
 * Same-origin / CSRF-style checks for cookie-authenticated mutating API routes.
 * Server Actions already benefit from Next.js action origin checks; these helpers
 * cover explicit Route Handlers (invite, checkout, analyze).
 */

import { parseConfiguredAppOrigin } from "@/lib/server/canonical-app-origin";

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
 * origin, or when both are absent (non-browser / same-network tooling).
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

  // Local / preview without NEXT_PUBLIC_APP_URL: allow localhost origins only.
  if (!configured) {
    return (
      candidate.startsWith("http://localhost:") ||
      candidate.startsWith("http://127.0.0.1:")
    );
  }

  return candidate === configured;
}

export function untrustedOriginResponse(): Response {
  return Response.json(
    { error: "Request origin is not allowed." },
    { status: 403 }
  );
}
