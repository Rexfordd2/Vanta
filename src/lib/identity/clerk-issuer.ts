import { isClerkDevelopmentHost } from "@/lib/identity/nonproduction-environment-guard.mjs";

/** Athlete Houze shared Clerk Development instance. Never a production issuer. */
export const SHARED_CLERK_DEVELOPMENT_ISSUER =
  "https://outgoing-mite-62.clerk.accounts.dev";

export function normalizeClerkIssuer(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const withScheme = raw.includes("://") ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    return `${url.protocol}//${url.host}`.replace(/\/$/, "");
  } catch {
    return "";
  }
}

/**
 * Production accepts only an explicitly configured non-development issuer.
 * Development accepts the shared Development instance or another
 * `*.clerk.accounts.dev` issuer named by CLERK_ISSUER_DOMAIN.
 */
export function allowedClerkIssuer(input: {
  claimsIssuer: string | null | undefined;
  configuredDomain: string | null | undefined;
  vercelEnv?: string | null;
  nodeEnv?: string | null;
  supabaseUrl?: string | null;
  productionProjectRef?: string | null;
}): string | null {
  const issuer = normalizeClerkIssuer(input.claimsIssuer);
  if (!issuer) return null;
  const configured = normalizeClerkIssuer(input.configuredDomain);
  const vercelEnv = input.vercelEnv ?? "";
  const previewRuntime = vercelEnv === "preview" || vercelEnv === "development";
  const productionRuntime =
    vercelEnv === "production" ||
    (input.nodeEnv === "production" && !previewRuntime);
  const productionDatabase = Boolean(
    input.productionProjectRef &&
      String(input.supabaseUrl ?? "").includes(input.productionProjectRef)
  );
  const production = productionRuntime || productionDatabase;

  if (production) {
    if (!configured || configured === SHARED_CLERK_DEVELOPMENT_ISSUER) return null;
    let host = "";
    try {
      host = new URL(configured).host;
    } catch {
      return null;
    }
    if (isClerkDevelopmentHost(host)) return null;
    return issuer === configured ? issuer : null;
  }

  let host = "";
  try {
    host = new URL(issuer).host;
  } catch {
    return null;
  }
  if (!isClerkDevelopmentHost(host)) return null;
  if (issuer === SHARED_CLERK_DEVELOPMENT_ISSUER) return issuer;
  return configured && issuer === configured ? issuer : null;
}
