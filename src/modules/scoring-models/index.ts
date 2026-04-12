import type { MovementId } from "@/types/movements";
import type { ScoringModel } from "@/types/scoring";
import {
  BASIC_JUMP_TAKEOFF_SCORING_MODEL,
  FIRST_STEP_ACCELERATION_SCORING_MODEL,
  LANDING_MECHANICS_SCORING_MODEL,
  SPRINT_MECHANICS_SCORING_MODEL,
} from "@/modules/movements";

export const SCORING_MODELS: Record<MovementId, ScoringModel> = {
  "first-step-acceleration": FIRST_STEP_ACCELERATION_SCORING_MODEL,
  "sprint-mechanics": SPRINT_MECHANICS_SCORING_MODEL,
  "basic-jump-takeoff": BASIC_JUMP_TAKEOFF_SCORING_MODEL,
  "landing-mechanics": LANDING_MECHANICS_SCORING_MODEL,
};

export function getScoringModel(movementId: MovementId): ScoringModel {
  const model = SCORING_MODELS[movementId];
  if (!model) {
    throw new Error(`No scoring model for movement: ${movementId}`);
  }
  return model;
}
