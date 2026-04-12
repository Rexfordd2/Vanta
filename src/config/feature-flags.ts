/**
 * Vanta Feature Flags
 *
 * Typed feature flags with environment variable overrides.
 * Defaults represent the safe "production off" state.
 *
 * Override in .env.local for local dev:
 *   NEXT_PUBLIC_DEMO_MODE=true
 *   NEXT_PUBLIC_BILLING_ENABLED=true
 *   NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK=false
 */

function envBool(key: string, defaultValue: boolean): boolean {
  if (typeof process === "undefined") return defaultValue;
  const val = process.env[key];
  if (val === undefined || val === "") return defaultValue;
  return val === "true" || val === "1";
}

export interface FeatureFlags {
  /**
   * Demo mode — bypasses auth and surfaces seeded demonstration data.
   * Used for investor demos and sales calls.
   * Default: false
   */
  demoMode: boolean;

  /**
   * Manual review fallback — routes low-confidence rep analyses to the
   * coach's manual review queue instead of auto-publishing results.
   * Default: true (production-safe; coaches review uncertain reps)
   */
  manualReviewFallback: boolean;

  /**
   * Billing enabled — gates paid-plan features (team management, exports,
   * advanced analytics). When false, all features are accessible.
   * Default: false (MVP ships without billing gate)
   */
  billingEnabled: boolean;
}

export const FLAGS: FeatureFlags = {
  demoMode: envBool("NEXT_PUBLIC_DEMO_MODE", false),
  manualReviewFallback: envBool("NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK", true),
  billingEnabled: envBool("NEXT_PUBLIC_BILLING_ENABLED", false),
};

/**
 * Server-side only flags (not prefixed with NEXT_PUBLIC_).
 * Accessible in Server Components, API routes, and server actions.
 */
export const SERVER_FLAGS = {
  enableDebugLogging: envBool("ENABLE_DEBUG_LOGGING", false),
  skipAnalysisCache: envBool("SKIP_ANALYSIS_CACHE", false),
} as const;

export type FlagKey = keyof FeatureFlags;
