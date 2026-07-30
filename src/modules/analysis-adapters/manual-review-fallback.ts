import type { AnalysisAdapter, ManualReviewInput } from "./types";
import { MOVEMENT_IDS } from "@/types/movements";
import { buildInsufficientMovementResult } from "./insufficient-data-result";

/**
 * Legacy "manual review fallback" adapter.
 *
 * Production rule: never invent metric scores (no synthetic 50s) for an uploaded
 * athlete. When the orchestrator / callers need a review placeholder, return the
 * explicit insufficient-data result so athletes see Ungraded + coach review.
 *
 * Callers that already have trusted MetricObservation[] should use
 * `productionHybridAdapter` instead.
 */
export const manualReviewFallback: AnalysisAdapter = {
  adapterId: "manual-review-fallback",
  provider: "manual-review",
  supportedMovements: [...MOVEMENT_IDS],

  analyze(request) {
    return buildInsufficientMovementResult({
      repId: request.repId,
      movementId: request.movementId,
      cameraAngle: request.cameraAngle,
      reasons: [
        "Automated confidence was too low to publish a grade without coach review.",
        typeof request.rawPayload === "string" ? request.rawPayload : "",
      ].filter(Boolean),
    });
  },
};

export function createManualReviewResult(input: ManualReviewInput) {
  return manualReviewFallback.analyze({
    repId: input.repId,
    movementId: input.movementId,
    confidenceOverride: 20,
    rawPayload: input.note,
  });
}
