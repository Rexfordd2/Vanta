/**
 * Safe redirect path allowlist helpers (relative paths only).
 * Rejects open redirects, protocol-relative URLs, host confusion, and login loops.
 */

const AUTH_ENTRY_PATHS = new Set([
  "/login",
  "/signup",
  "/forgot-password",
]);

function stripControlChars(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

/**
 * Returns true when `path` is a same-origin relative path safe for redirects.
 */
export function isSafeRelativeRedirect(path: string): boolean {
  if (!path) return false;
  if (typeof path !== "string") return false;
  if (!path.startsWith("/")) return false;
  if (path.startsWith("//")) return false;
  if (path.includes("\\")) return false;
  if (stripControlChars(path)) return false;
  // Block scheme-relative and encoded scheme tricks before URL parsing.
  if (/^\/[\\/]/.test(path)) return false;
  if (/^\/\s*https?:/i.test(path)) return false;

  const decodedPath = safeDecode(path);
  if (decodedPath !== path) {
    if (stripControlChars(decodedPath)) return false;
    if (decodedPath.startsWith("//")) return false;
    if (decodedPath.includes("\\")) return false;
    if (/^https?:/i.test(decodedPath) || decodedPath.startsWith("//")) {
      return false;
    }
  }

  const lower = path.toLowerCase();
  if (lower.startsWith("/javascript:") || lower.startsWith("/data:")) {
    return false;
  }
  if (lower.includes("javascript:") || lower.includes("data:text")) {
    return false;
  }

  try {
    const url = new URL(path, "https://vanta.invalid");
    if (url.origin !== "https://vanta.invalid") return false;
    if (url.username || url.password) return false;
    if (stripControlChars(url.pathname) || stripControlChars(url.search)) {
      return false;
    }
    // Nested redirect params that themselves encode an external URL.
    const nested = url.searchParams.get("next") ?? url.searchParams.get("returnTo");
    if (nested) {
      const decoded = safeDecode(nested);
      if (
        decoded.startsWith("http:") ||
        decoded.startsWith("https:") ||
        decoded.startsWith("//") ||
        decoded.includes("\\") ||
        stripControlChars(decoded)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function safeDecode(value: string): string {
  let current = value;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

/**
 * Canonical safe-return helper. Same rules as sanitizeInternalRedirect:
 * internal relative paths only; reject absolute, protocol-relative, and malformed targets.
 */
export function sanitizeReturnPath(
  candidate: string | null | undefined,
  fallback = "/"
): string {
  return sanitizeInternalRedirect(candidate, fallback);
}

/**
 * Returns a safe internal return path, or null when missing, unsafe, or an auth-entry loop.
 */
export function parseSafeReturnPath(
  candidate: string | null | undefined
): string | null {
  const raw = typeof candidate === "string" ? candidate.trim() : "";
  if (!raw || !isSafeRelativeRedirect(raw)) return null;
  try {
    const url = new URL(raw, "https://vanta.invalid");
    const pathname = url.pathname || "/";
    if (AUTH_ENTRY_PATHS.has(pathname)) return null;
    return `${pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/**
 * Attach a sanitized `next` query param onto an internal destination.
 * Leaves the destination unchanged when `next` is missing or unsafe.
 */
export function withSafeReturnQuery(
  destination: string,
  next: string | null | undefined
): string {
  const destRaw = typeof destination === "string" ? destination.trim() : "";
  if (!destRaw.startsWith("/") || destRaw.startsWith("//") || destRaw.includes("\\")) {
    return "/";
  }
  const safeNext = parseSafeReturnPath(next);
  try {
    const url = new URL(destRaw, "https://vanta.invalid");
    if (url.origin !== "https://vanta.invalid") return "/";
    if (safeNext) {
      url.searchParams.set("next", safeNext);
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

/**
 * Normalize a user-supplied next/returnTo/redirectTo value to a safe internal path.
 * Returns fallback when the value is missing, unsafe, or would create a login loop.
 */
export function sanitizeInternalRedirect(
  candidate: string | null | undefined,
  fallback = "/"
): string {
  const raw = typeof candidate === "string" ? candidate.trim() : "";
  if (!raw || !isSafeRelativeRedirect(raw)) {
    return fallback.startsWith("/") && isSafeRelativeRedirect(fallback)
      ? fallback
      : "/";
  }

  try {
    const url = new URL(raw, "https://vanta.invalid");
    const pathname = url.pathname || "/";

    // Avoid /login?next=/login (and similar auth-entry loops).
    if (AUTH_ENTRY_PATHS.has(pathname)) {
      return fallback.startsWith("/") && isSafeRelativeRedirect(fallback)
        ? fallback
        : "/";
    }

    return `${pathname}${url.search}${url.hash}`;
  } catch {
    return fallback.startsWith("/") && isSafeRelativeRedirect(fallback)
      ? fallback
      : "/";
  }
}
