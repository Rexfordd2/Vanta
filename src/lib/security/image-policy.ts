/**
 * Vanta image-processing security policy (Option A — optimizer disabled).
 *
 * Sharp remains a transitive optional dependency of Next.js for install/graph
 * reasons, but runtime image optimization is disabled so `/_next/image` is not
 * a meaningful decode/transform surface.
 */

export const VANTA_IMAGE_SECURITY_POLICY = {
  remediation: "option_a_unoptimized" as const,
  optimizerEnabled: false,
  /** Next.js images.unoptimized must be true. */
  unoptimized: true,
  /** No remote hosts may be allowlisted for the optimizer. */
  remotePatternsAllowed: [] as readonly string[],
  domainsAllowed: [] as readonly string[],
  dangerouslyAllowSVG: false,
  /** Private signed athlete assets must never be routed through public optimization. */
  allowPrivateSignedUrlsInOptimizer: false,
  /** User-supplied absolute URLs must not enter next/image / getImageProps. */
  allowUserControlledOptimizerUrls: false,
  expectedSharpAdvisory: "GHSA-f88m-g3jw-g9cj",
  sharpDirectDependency: false,
  runtimeSharpReachable: false,
} as const;

export type VantaImageSecurityPolicy = typeof VANTA_IMAGE_SECURITY_POLICY;

/** Hostnames that may appear in plain <img> tags (never via next/image optimizer). */
export const ALLOWED_PLAIN_IMG_HOST_SUFFIXES = [
  "scdn.co",
  "spotifycdn.com",
  "sndcdn.com",
] as const;

/**
 * Returns true when a candidate URL must not be passed to Next image optimization.
 * Signed storage URLs, arbitrary https hosts, and data/blob URLs are rejected for
 * the optimizer path (plain <img> for CDN artwork is a separate, non-sharp path).
 */
export function isForbiddenOptimizerImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    // Same-origin static paths are fine if optimization were enabled; with
    // unoptimized they still must not be user-controlled absolute remotes.
    return false;
  }
  try {
    const url = new URL(trimmed, "https://vanta.invalid");
    if (url.protocol !== "http:" && url.protocol !== "https:") return true;
    if (url.searchParams.has("token") || url.searchParams.has("X-Amz-Signature")) {
      return true;
    }
    // Any absolute remote URL is forbidden for the optimizer.
    if (url.origin !== "https://vanta.invalid") return true;
    return false;
  } catch {
    return true;
  }
}

export function assertImageConfigMatchesPolicy(images: {
  unoptimized?: boolean;
  remotePatterns?: unknown[];
  domains?: unknown[];
  dangerouslyAllowSVG?: boolean;
  loader?: string;
}): void {
  if (images.unoptimized !== true) {
    throw new Error("Vanta image policy requires images.unoptimized === true");
  }
  if (Array.isArray(images.remotePatterns) && images.remotePatterns.length > 0) {
    throw new Error("Vanta image policy forbids remotePatterns allowlists");
  }
  if (Array.isArray(images.domains) && images.domains.length > 0) {
    throw new Error("Vanta image policy forbids images.domains allowlists");
  }
  if (images.dangerouslyAllowSVG === true) {
    throw new Error("Vanta image policy forbids dangerouslyAllowSVG");
  }
  if (images.loader && images.loader !== "default") {
    throw new Error("Vanta image policy forbids custom image loaders");
  }
}
