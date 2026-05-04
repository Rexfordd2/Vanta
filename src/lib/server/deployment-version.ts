import pkg from "../../../package.json";

/**
 * Build identity for probes (`/api/health`, `/api/launch/status`) — never secret.
 *
 * Fallback order matches operator env conventions:
 * `NEXT_PUBLIC_APP_VERSION` → `APP_COMMIT_SHA` → `VERCEL_GIT_COMMIT_SHA` → package.json version.
 */
export function resolveDeploymentAppVersion(): string {
  const fromPublic = process.env.NEXT_PUBLIC_APP_VERSION?.trim();
  if (fromPublic) return fromPublic;

  const fromSha =
    process.env.APP_COMMIT_SHA?.trim() ||
    process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (fromSha) return fromSha;

  const v =
    typeof pkg.version === "string" ? pkg.version.trim() : "";
  return v.length > 0 ? v : "unknown";
}
