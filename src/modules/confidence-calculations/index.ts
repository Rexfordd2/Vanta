import type { ConfidenceRating } from "@/types/analysis";
import type { MetricScore } from "@/types/scoring";

interface CalculateConfidenceInput {
  metricScores: MetricScore[];
  adapterConfidenceScore?: number;
  notes?: string[];
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function calculateConfidenceRating({
  metricScores,
  adapterConfidenceScore,
  notes = [],
}: CalculateConfidenceInput): ConfidenceRating {
  const metricConfidence =
    metricScores.length === 0
      ? 0
      : metricScores.reduce((sum, metric) => sum + metric.confidenceScore, 0) /
        metricScores.length;

  const blendedScore =
    adapterConfidenceScore === undefined
      ? metricConfidence
      : metricConfidence * 0.45 + adapterConfidenceScore * 0.55;

  const score = clampScore(blendedScore);
  const reasons = [...notes];

  if (score < 50) {
    reasons.push("Low confidence: route this rep to coach review.");
  } else if (score < 75) {
    reasons.push("Confidence is usable but should be monitored.");
  }

  const level = score >= 80 ? "high" : score >= 55 ? "medium" : "low";

  return {
    score,
    level,
    reasons,
    requiresReview: level === "low",
  };
}
