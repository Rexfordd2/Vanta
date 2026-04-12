import type { FaultDefinition } from "@/types/faults";
import type { MovementId } from "@/types/movements";
import type { DetectedFault, FaultSeverity } from "@/types/faults";
import type { MetricScore } from "@/types/scoring";
import {
  BASIC_JUMP_TAKEOFF_FAULTS,
  FIRST_STEP_ACCELERATION_FAULTS,
  LANDING_MECHANICS_FAULTS,
  SPRINT_MECHANICS_FAULTS,
} from "@/modules/movements";

/**
 * Fault registry — biomechanical faults per movement.
 * Fault IDs are scoped to their movement (e.g., "fsa:upright-start").
 */
export const FAULT_REGISTRY: Record<MovementId, FaultDefinition[]> = {
  "first-step-acceleration": FIRST_STEP_ACCELERATION_FAULTS,
  "sprint-mechanics": SPRINT_MECHANICS_FAULTS,
  "basic-jump-takeoff": BASIC_JUMP_TAKEOFF_FAULTS,
  "landing-mechanics": LANDING_MECHANICS_FAULTS,
};

export function getFaultsForMovement(movementId: MovementId): FaultDefinition[] {
  return FAULT_REGISTRY[movementId] ?? [];
}

export function getFaultById(
  movementId: MovementId,
  faultId: string
): FaultDefinition | undefined {
  return FAULT_REGISTRY[movementId]?.find((f) => f.id === faultId);
}

const FAULT_SEVERITY_WEIGHT: Record<FaultSeverity, number> = {
  critical: 3,
  major: 2,
  minor: 1,
};

export function inferDetectedFaults(
  movementId: MovementId,
  metricScores: MetricScore[],
  defaultConfidenceScore = 75
): DetectedFault[] {
  return metricScores
    .flatMap((metricScore) => {
      const fault = [...(FAULT_REGISTRY[movementId] ?? [])]
        .filter(
          (candidate) =>
          candidate.metricId === metricScore.metricId &&
          metricScore.score <= candidate.typicalScoreRange[1]
        )
        .sort((left, right) => {
          const severityDelta =
            FAULT_SEVERITY_WEIGHT[right.severity] -
            FAULT_SEVERITY_WEIGHT[left.severity];

          if (severityDelta !== 0) {
            return severityDelta;
          }

          return left.typicalScoreRange[1] - right.typicalScoreRange[1];
        })[0];

      if (!fault) {
        return [];
      }

      return [
        {
          faultId: fault.id,
          movementId,
          name: fault.name,
          severity: fault.severity,
          metricId: fault.metricId,
          impactScore: Math.max(0, 100 - metricScore.score),
          confidenceScore: Math.round(
            (metricScore.confidenceScore + defaultConfidenceScore) / 2
          ),
          observation: fault.athleteExplanation ?? fault.description,
        },
      ];
    })
    .sort((a, b) => b.impactScore - a.impactScore);
}

export function selectPrimaryFault(
  detectedFaults: DetectedFault[]
): DetectedFault | null {
  if (detectedFaults.length === 0) {
    return null;
  }

  return [...detectedFaults].sort((left, right) => {
    const severityDelta =
      FAULT_SEVERITY_WEIGHT[right.severity] -
      FAULT_SEVERITY_WEIGHT[left.severity];

    if (severityDelta !== 0) {
      return severityDelta;
    }

    if (right.impactScore !== left.impactScore) {
      return right.impactScore - left.impactScore;
    }

    return right.confidenceScore - left.confidenceScore;
  })[0];
}
