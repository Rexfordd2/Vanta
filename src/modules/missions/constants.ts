import type { MovementId } from "@/types/movements";
import { SCORING_PROFILES } from "@/modules/scoring/profiles";

/**
 * Default trial window duration in hours per movement.
 * Coaches can override when assigning a trial.
 */
export const DEFAULT_TRIAL_DURATION_HOURS: Record<MovementId, number> = {
  "first-step-acceleration": 48,
  "sprint-mechanics": 48,
  "basic-jump-takeoff": 72,
  "landing-mechanics": 72,
};

/**
 * Default pass thresholds per movement (delegates to scoring profiles).
 * Coaches can raise but not lower these when assigning a trial.
 */
export function getDefaultPassThreshold(movementId: MovementId): number {
  return SCORING_PROFILES[movementId].trialPassThreshold;
}

/** Maximum number of concurrent active trials per athlete */
export const MAX_ACTIVE_TRIALS_PER_ATHLETE = 3;
