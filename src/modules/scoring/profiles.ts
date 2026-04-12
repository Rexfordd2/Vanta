import type { MovementId, MovementProfile } from "@/types/movements";
import type { ScoringProfile } from "@/types/scoring";
import { SCORING_MODELS } from "@/modules/scoring-models";
import { MOVEMENT_REGISTRY } from "@/types/movements";
import {
  BASIC_JUMP_TAKEOFF_METRICS,
  FIRST_STEP_ACCELERATION_METRICS,
  LANDING_MECHANICS_METRICS,
  SPRINT_MECHANICS_METRICS,
} from "@/modules/movements";

export const MOVEMENT_PROFILES: Record<MovementId, MovementProfile> = {
  "first-step-acceleration": {
    movementId: "first-step-acceleration",
    name: MOVEMENT_REGISTRY["first-step-acceleration"].name,
    description: MOVEMENT_REGISTRY["first-step-acceleration"].description,
    scoringModelId: "fsa-v2",
    outputMetricIds: ["projectionAngle", "launchEfficiency"],
    metricDefinitions: FIRST_STEP_ACCELERATION_METRICS,
  },
  "sprint-mechanics": {
    movementId: "sprint-mechanics",
    name: MOVEMENT_REGISTRY["sprint-mechanics"].name,
    description: MOVEMENT_REGISTRY["sprint-mechanics"].description,
    scoringModelId: "sm-v2",
    outputMetricIds: ["contactEfficiencyProxy"],
    metricDefinitions: SPRINT_MECHANICS_METRICS,
  },
  "basic-jump-takeoff": {
    movementId: "basic-jump-takeoff",
    name: MOVEMENT_REGISTRY["basic-jump-takeoff"].name,
    description: MOVEMENT_REGISTRY["basic-jump-takeoff"].description,
    scoringModelId: "bjt-v2",
    outputMetricIds: ["forceDirection"],
    metricDefinitions: BASIC_JUMP_TAKEOFF_METRICS,
  },
  "landing-mechanics": {
    movementId: "landing-mechanics",
    name: MOVEMENT_REGISTRY["landing-mechanics"].name,
    description: MOVEMENT_REGISTRY["landing-mechanics"].description,
    scoringModelId: "lm-v2",
    outputMetricIds: ["softnessForceAbsorptionProxy"],
    metricDefinitions: LANDING_MECHANICS_METRICS,
  },
};

export function getMovementProfile(movementId: MovementId): MovementProfile {
  const profile = MOVEMENT_PROFILES[movementId];
  if (!profile) {
    throw new Error(`No movement profile for movement: ${movementId}`);
  }
  return profile;
}

export function getScoringProfile(movementId: MovementId): ScoringProfile {
  const profile = getMovementProfile(movementId);
  const model = SCORING_MODELS[movementId];

  return {
    movementId,
    version: model.version,
    trialPassThreshold: model.trialPassThreshold,
    components: profile.metricDefinitions,
  };
}

export const SCORING_PROFILES: Record<MovementId, ScoringProfile> = {
  "first-step-acceleration": getScoringProfile("first-step-acceleration"),
  "sprint-mechanics": getScoringProfile("sprint-mechanics"),
  "basic-jump-takeoff": getScoringProfile("basic-jump-takeoff"),
  "landing-mechanics": getScoringProfile("landing-mechanics"),
};
