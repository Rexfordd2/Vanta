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
 *   NEXT_PUBLIC_ENABLE_GAME_MODE=true
 *   NEXT_PUBLIC_ENABLE_LIVE_CAMERA=true — opt-in live record (off by default)
 *   NEXT_PUBLIC_CLIENT_POSE=false — disable MediaPipe landmark extraction before analyze
 *   NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE=true — development-only V2 motion capture engine
 */

function envBoolValue(val: string | undefined, defaultValue: boolean): boolean {
  if (val === undefined || val === "") return defaultValue;
  return val === "true" || val === "1";
}

export interface FeatureFlags {
  /**
   * Demo mode — bypasses auth and surfaces seeded demonstration data.
   * Used for product demos and walkthroughs.
   * Default: false
   */
  demoMode: boolean;

  /**
   * Manual review fallback — routes low-confidence / unusable clips to the
   * coach review queue instead of inventing metric scores.
   * Default: true (production-safe; coaches review uncertain reps)
   */
  manualReviewFallback: boolean;

  /**
   * Billing enabled — gates paid-plan features (team management, exports,
   * advanced analytics). When false, all features are accessible.
   * Default: false (MVP ships without billing gate)
   */
  billingEnabled: boolean;

  /**
   * Game mode (MVP5) enabled — surfaces optional trials/challenge UX.
   * Default: false (kept out of closed-beta readiness requirements)
   */
  gameMode: boolean;

  /**
   * Run lightweight MediaPipe pose sampling in the athlete browser before grading.
   * When false or when WASM fails, the server falls back to low-confidence/manual-review routing.
   * Default: true
   */
  clientPoseExtraction: boolean;

  /**
   * Live camera capture on Grade. Disabled by default until restart-loop / cleanup
   * QA is signed off. Upload-from-camera-roll remains the supported path.
   * Default: false
   */
  liveCamera: boolean;

  /**
   * Vanta V2 motion capture engine (adaptive dense sampling, presented-frame
   * timestamps, provider abstraction). Development only: ignored on a Vercel
   * production deployment even when the env var is set. Unvalidated for scoring.
   * Default: false
   */
  v2MotionCapture: boolean;
}

/** True on a Vercel production deployment (client or server). */
export function isVercelProductionDeployment(
  env: { NEXT_PUBLIC_VERCEL_ENV?: string; VERCEL_ENV?: string } = {
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
    VERCEL_ENV: process.env.VERCEL_ENV,
  }
): boolean {
  return (env.NEXT_PUBLIC_VERCEL_ENV ?? env.VERCEL_ENV) === "production";
}

/** V2 capture flag resolution (exported for tests). */
export function resolveV2MotionCaptureFlag(
  value: string | undefined,
  productionDeployment: boolean
): boolean {
  if (productionDeployment) return false;
  return envBoolValue(value, false);
}

export const FLAGS: FeatureFlags = {
  demoMode: envBoolValue(process.env.NEXT_PUBLIC_DEMO_MODE, false),
  manualReviewFallback: envBoolValue(process.env.NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK, true),
  billingEnabled: envBoolValue(process.env.NEXT_PUBLIC_BILLING_ENABLED, false),
  gameMode: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_GAME_MODE, false),
  clientPoseExtraction: envBoolValue(process.env.NEXT_PUBLIC_CLIENT_POSE, true),
  liveCamera: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_LIVE_CAMERA, false),
  v2MotionCapture: resolveV2MotionCaptureFlag(
    process.env.NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE,
    isVercelProductionDeployment()
  ),
};

/**
 * Server-side only flags (not prefixed with NEXT_PUBLIC_).
 * Accessible in Server Components, API routes, and server actions.
 */
export const SERVER_FLAGS = {
  enableDebugLogging: envBoolValue(process.env.ENABLE_DEBUG_LOGGING, false),
  skipAnalysisCache: envBoolValue(process.env.SKIP_ANALYSIS_CACHE, false),
} as const;

export type FlagKey = keyof FeatureFlags;
