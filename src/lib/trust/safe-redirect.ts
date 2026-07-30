/**
 * Safe redirect path allowlist helpers (relative paths only).
 */

export function isSafeRelativeRedirect(path: string): boolean {
  if (!path) return false;
  if (!path.startsWith("/")) return false;
  if (path.startsWith("//")) return false;
  if (path.includes("\\")) return false;
  if (/[\u0000-\u001f]/.test(path)) return false;
  try {
    const url = new URL(path, "https://vanta.invalid");
    return url.origin === "https://vanta.invalid";
  } catch {
    return false;
  }
}
