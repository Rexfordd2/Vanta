import type { MovementScoringResult, NextAction } from "@/types/analysis";
import type { DetectedFault } from "@/types/faults";
import type { MetricScore } from "@/types/scoring";
import { getBand } from "@/types/scoring";
import { getMovementProfile, getScoringProfile } from "./profiles";
import { getScoringModel } from "@/modules/scoring-models";
import {
  getFaultById,
  inferDetectedFaults,
  selectPrimaryFault,
} from "@/modules/faults";
import { applyAutomatedResultContract } from "@/modules/faults/primary-leak-contract";
import {
  buildRecommendedCues,
  selectPrimaryCue,
} from "@/modules/cues";
import { calculateConfidenceRating } from "@/modules/confidence-calculations";

export * from "./profiles";

interface MetricInput {
  metricId: string;
  score: number;
  confidenceScore?: number;
  rawValue?: number | null;
}

interface ScoreRepInput {
  repId: string;
  movementId: MovementScoringResult["movementId"];
  provider: string;
  adapterId: string;
  metricInputs: MetricInput[];
  detectedFaultIds?: string[];
  confidenceScore?: number;
  repHistory?: Array<Pick<MovementScoringResult, "totalScore">>;
  analyzedAt?: string;
  notes?: string[];
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function weightedAverage(metricScores: MetricScore[]): number | null {
  if (metricScores.length === 0) {
    return null;
  }

  const totalWeight = metricScores.reduce((sum, metric) => sum + metric.weight, 0);

  if (totalWeight === 0) {
    return clampScore(average(metricScores.map((metric) => metric.score)));
  }

  return clampScore(
    metricScores.reduce(
      (sum, metric) => sum + metric.score * (metric.weight / totalWeight),
      0
    )
  );
}

function calculateConsistencyScore(
  history: Array<Pick<MovementScoringResult, "totalScore">>,
  currentScore: number,
  threshold: number
): number | null {
  const totals = [...history.map((rep) => rep.totalScore), currentScore];

  if (totals.length < threshold) {
    return null;
  }

  const mean = average(totals);
  const variance =
    totals.reduce((sum, score) => sum + (score - mean) ** 2, 0) / totals.length;
  const stdDev = Math.sqrt(variance);

  return clampScore(100 - stdDev * 3);
}

function getNextAction(
  requiresReview: boolean,
  totalScore: number,
  threshold: number
): NextAction {
  if (requiresReview) {
    return "review";
  }

  return totalScore >= threshold ? "advance" : "retry";
}

function mapDetectedFaults(
  movementId: MovementScoringResult["movementId"],
  faultIds: string[],
  metricScores: MetricScore[],
  confidenceScore: number
): DetectedFault[] {
  return faultIds.flatMap((faultId) => {
    const definition = getFaultById(movementId, faultId);
    if (!definition) {
      return [];
    }

    const metricScore = metricScores.find(
      (metric) => metric.metricId === definition.metricId
    );

    return [
      {
        faultId: definition.id,
        movementId,
        name: definition.name,
        severity: definition.severity,
        metricId: definition.metricId,
        impactScore: clampScore(100 - (metricScore?.score ?? 50)),
        confidenceScore,
        observation: definition.athleteExplanation ?? definition.description,
      },
    ];
  });
}

export function scoreRep({
  repId,
  movementId,
  provider,
  adapterId,
  metricInputs,
  detectedFaultIds,
  confidenceScore,
  repHistory = [],
  analyzedAt = new Date().toISOString(),
  notes = [],
}: ScoreRepInput): MovementScoringResult {
  const movementProfile = getMovementProfile(movementId);
  const scoringModel = getScoringModel(movementId);

  const metricScores: MetricScore[] = movementProfile.metricDefinitions.map(
    (definition) => {
      const input = metricInputs.find((metric) => metric.metricId === definition.id);
      const score = clampScore(input?.score ?? 0);

      return {
        metricId: definition.id,
        label: definition.label,
        dimension: definition.dimension,
        score,
        band: getBand(score),
        weight: definition.weight,
        confidenceScore: clampScore(input?.confidenceScore ?? confidenceScore ?? 75),
        rawValue: input?.rawValue,
        unit: definition.unit,
      };
    }
  );

  const qualityScore =
    weightedAverage(metricScores.filter((metric) => metric.dimension === "quality")) ??
    0;
  const outputScore = weightedAverage(
    metricScores.filter((metric) => metric.dimension === "output")
  );
  const baseScore =
    outputScore === null
      ? qualityScore
      : clampScore(
          qualityScore * scoringModel.qualityWeight +
            outputScore * scoringModel.outputWeight
        );
  const consistencyScore = calculateConsistencyScore(
    repHistory,
    baseScore,
    scoringModel.consistencyRepThreshold
  );
  const totalScore =
    consistencyScore === null
      ? baseScore
      : clampScore(
          baseScore * (1 - scoringModel.consistencyWeight) +
            consistencyScore * scoringModel.consistencyWeight
        );
  const confidenceRating = calculateConfidenceRating({
    metricScores,
    adapterConfidenceScore: confidenceScore,
    notes,
  });
  const finalDetectedFaults =
    detectedFaultIds && detectedFaultIds.length > 0
      ? mapDetectedFaults(
          movementId,
          detectedFaultIds,
          metricScores,
          confidenceRating.score
        )
      : inferDetectedFaults(movementId, metricScores, confidenceRating.score);
  const primaryFault = selectPrimaryFault(finalDetectedFaults);
  const recommendedCues = buildRecommendedCues(movementId, finalDetectedFaults);
  const primaryCue = selectPrimaryCue(recommendedCues, primaryFault);
  const nextAction = getNextAction(
    confidenceRating.requiresReview,
    totalScore,
    scoringModel.trialPassThreshold
  );

  const unscored: MovementScoringResult = {
    repId,
    movementId,
    totalScore,
    qualityScore,
    outputScore,
    consistencyScore,
    confidenceScore: confidenceRating.score,
    confidenceRating,
    band: getBand(totalScore),
    metricScores,
    detectedFaults: finalDetectedFaults,
    recommendedCues,
    primaryFault,
    primaryCue,
    nextAction,
    provider,
    adapterId,
    analyzedAt,
    notes: confidenceRating.reasons,
    publishedToAthlete: !confidenceRating.requiresReview,
  };

  return applyAutomatedResultContract(unscored);
}

export { getBand, getScoringProfile, selectPrimaryFault, selectPrimaryCue };
export { applyAutomatedResultContract } from "@/modules/faults/primary-leak-contract";
