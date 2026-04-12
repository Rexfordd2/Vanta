import type { AnalysisAdapter, AnalysisRequest, ManualReviewInput } from "./types";
import { MOVEMENT_IDS } from "@/types/movements";
import { getMovementProfile } from "@/modules/movement-profiles";
import { scoreRep } from "@/modules/scoring";

function buildFallbackMetrics(request: AnalysisRequest) {
  const profile = getMovementProfile(request.movementId);

  return profile.metricDefinitions.map((metric) => ({
    metricId: metric.id,
    score: 50,
    confidenceScore: 30,
    rawValue: null,
  }));
}

export const manualReviewFallback: AnalysisAdapter = {
  adapterId: "manual-review-fallback",
  provider: "manual-review",
  supportedMovements: [...MOVEMENT_IDS],

  analyze(request) {
    return scoreRep({
      repId: request.repId,
      movementId: request.movementId,
      provider: this.provider,
      adapterId: this.adapterId,
      metricInputs: request.metricObservations ?? buildFallbackMetrics(request),
      detectedFaultIds: request.detectedFaultIds,
      confidenceScore: request.confidenceOverride ?? 25,
      repHistory: request.previousResults ?? [],
      notes: ["Fallback analysis created because automated confidence was too low."],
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
