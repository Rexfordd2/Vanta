import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementScoringResult } from "@/types/analysis";
import type { MovementId } from "@/types/movements";

const ADAPTER_ID = "insufficient-data-v1";
const PROVIDER = "vanta-insufficient-data";

/**
 * When pose / landmark data cannot support automated geometry, we still persist a
 * row for coach workflow but **do not fabricate per-metric scores** (no fake 50s).
 */
export function buildInsufficientMovementResult(input: {
  repId: string;
  movementId: MovementId;
  cameraAngle?: AnalysisCameraAngle;
  reasons: string[];
}): MovementScoringResult {
  const notes = [
    ...input.reasons,
    "Automated grading needs visible joint positions across the rep.",
  ];
  return {
    repId: input.repId,
    movementId: input.movementId,
    totalScore: 0,
    qualityScore: 0,
    outputScore: null,
    consistencyScore: null,
    confidenceScore: 12,
    confidenceRating: {
      score: 12,
      level: "low",
      requiresReview: true,
      reasons: input.reasons,
    },
    band: "developing",
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
    primaryFault: null,
    primaryCue: null,
    nextAction: "review",
    provider: PROVIDER,
    adapterId: ADAPTER_ID,
    analyzedAt: new Date().toISOString(),
    notes,
    publishedToAthlete: false,
    leakClassification: {
      kind: "ungraded",
      rule: "requires_review_or_insufficient",
      threshold: null,
      evidenceMetricIds: [],
      effectiveScore: null,
    },
  };
}

export function isInsufficientDataAdapter(result: MovementScoringResult): boolean {
  return result.adapterId === ADAPTER_ID;
}
