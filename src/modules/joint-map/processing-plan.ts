import { getJointMapMovementContract } from "./movement-contracts";
import { MEASUREMENT_TIERS } from "./principles";
import { selectCheapestMeasurementTier } from "./observability";
import type {
  JointMapCaptureAssessment,
  JointMapEvidenceGraph,
  JointMapPhaseEvent,
  JointMapProcessingPlan,
  MeasurementCapability,
  MeasurementTierId,
} from "./types";

export interface PlanJointMapProcessingInput {
  captureAssessment: JointMapCaptureAssessment;
  evidenceGraph?: JointMapEvidenceGraph;
  phaseEvents?: JointMapPhaseEvent[];
  currentTier?: MeasurementTierId;
  requiredCapabilities?: MeasurementCapability[];
}

function tierRank(tierId: MeasurementTierId): number {
  return (
    MEASUREMENT_TIERS.find((tier) => tier.id === tierId)?.rank ??
    Number.MAX_SAFE_INTEGER
  );
}

function tierCost(tierId: MeasurementTierId) {
  return (
    MEASUREMENT_TIERS.find((tier) => tier.id === tierId)?.relativeCost ??
    "high"
  );
}

function higherTier(
  first: MeasurementTierId,
  second: MeasurementTierId
): MeasurementTierId {
  return tierRank(first) >= tierRank(second) ? first : second;
}

function hasCompleteDeclaredPhases(
  movementId: JointMapCaptureAssessment["movementId"],
  phaseEvents: JointMapPhaseEvent[] | undefined
): boolean {
  if (!phaseEvents) return true;
  const declared = getJointMapMovementContract(movementId).phases.map(
    (phase) => phase.id
  );
  const observed = new Set(phaseEvents.map((event) => event.phaseId));
  return declared.every((phaseId) => observed.has(phaseId));
}

/**
 * Chooses the least expensive next processing step that can answer the
 * decision-critical question.
 *
 * The plan intentionally does not force a precision upgrade just because a
 * higher tier exists. A higher-cost tier is selected when:
 * - the caller explicitly requires a capability unavailable at the current tier; or
 * - current evidence is review-level and the movement's precision path can
 *   resolve that uncertainty.
 */
export function planJointMapProcessing(
  input: PlanJointMapProcessingInput
): JointMapProcessingPlan {
  const currentTier = input.currentTier ?? "single_view_2d";
  const reasons: string[] = [];

  const explicitlyRequiredTier =
    input.requiredCapabilities && input.requiredCapabilities.length > 0
      ? selectCheapestMeasurementTier({
          capabilities: input.requiredCapabilities,
        }).id
      : currentTier;

  const graphMinimumTier =
    input.evidenceGraph?.minimumMeasurementTier ?? currentTier;
  const graphPrecisionTier =
    input.evidenceGraph?.precisionMeasurementTier ?? graphMinimumTier;

  const minimumRequiredTier = higherTier(
    explicitlyRequiredTier,
    graphMinimumTier
  );
  const precisionTier = higherTier(
    minimumRequiredTier,
    graphPrecisionTier
  );
  const phaseComplete = hasCompleteDeclaredPhases(
    input.captureAssessment.movementId,
    input.phaseEvents
  );

  if (tierRank(minimumRequiredTier) > tierRank(currentTier)) {
    reasons.push(
      `The requested measurement capability requires ${minimumRequiredTier}; the current ${currentTier} capture cannot directly support it.`
    );
    return {
      route: "upgrade_capture",
      currentTier,
      recommendedTier: minimumRequiredTier,
      executeCurrentScoring: false,
      requestNewCapture: true,
      relativeCost: tierCost(minimumRequiredTier),
      reasons,
    };
  }

  if (input.captureAssessment.decision === "recapture") {
    reasons.push(
      "Current evidence is not usable enough to justify scoring; repeat the low-cost capture before buying more precision."
    );
    reasons.push(...input.captureAssessment.reasons);
    return {
      route: "recapture_same_tier",
      currentTier,
      recommendedTier: currentTier,
      executeCurrentScoring: false,
      requestNewCapture: true,
      relativeCost: tierCost(currentTier),
      reasons,
    };
  }

  if (input.captureAssessment.decision === "review" || !phaseComplete) {
    if (tierRank(precisionTier) > tierRank(currentTier)) {
      reasons.push(
        `Current evidence is review-level and this movement has a defined ${precisionTier} precision path that can reduce view/plane uncertainty.`
      );
      if (!phaseComplete) {
        reasons.push(
          "One or more declared movement phases were not resolved from the current capture."
        );
      }
      reasons.push(...input.captureAssessment.reasons);
      return {
        route: "upgrade_capture",
        currentTier,
        recommendedTier: precisionTier,
        executeCurrentScoring: false,
        requestNewCapture: true,
        relativeCost: tierCost(precisionTier),
        reasons,
      };
    }

    reasons.push(
      "A higher-cost capture is not required by the current evidence contract; route this result to coach review instead."
    );
    if (!phaseComplete) {
      reasons.push(
        "One or more declared movement phases were not resolved from the current capture."
      );
    }
    reasons.push(...input.captureAssessment.reasons);
    return {
      route: "coach_review",
      currentTier,
      recommendedTier: currentTier,
      executeCurrentScoring: true,
      requestNewCapture: false,
      relativeCost: tierCost(currentTier),
      reasons,
    };
  }

  reasons.push(
    "Current capture meets the movement's minimum evidence contract; use the existing low-cost scoring path."
  );
  if (tierRank(precisionTier) > tierRank(currentTier)) {
    reasons.push(
      `${precisionTier} remains available as an optional precision upgrade only if a later decision requires it.`
    );
  }

  return {
    route: "score_now",
    currentTier,
    recommendedTier: currentTier,
    executeCurrentScoring: true,
    requestNewCapture: false,
    relativeCost: tierCost(currentTier),
    reasons,
  };
}
