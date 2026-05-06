import type { MovementScoringResult } from "@/types/analysis";

export interface MovementSubScores {
  alignment: number;
  rangeOfMotion: number;
  controlStability: number;
  tempoVelocityQuality: number;
  symmetry: number;
}

export interface MovementScoreSummary {
  total: number;
  label: "Elite" | "Strong" | "Solid" | "Needs Work" | "High Priority Fix";
  subScores: MovementSubScores;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function movementScoreLabel(score: number): MovementScoreSummary["label"] {
  if (score >= 90) return "Elite";
  if (score >= 80) return "Strong";
  if (score >= 70) return "Solid";
  if (score >= 60) return "Needs Work";
  return "High Priority Fix";
}

export function computeMovementScore(result: MovementScoringResult): MovementScoreSummary {
  const metricAvg =
    result.metricScores.length > 0
      ? result.metricScores.reduce((sum, m) => sum + m.score, 0) / result.metricScores.length
      : result.totalScore;
  const faultPenalty = result.detectedFaults.length * 3;

  const subScores: MovementSubScores = {
    alignment: clamp(metricAvg - faultPenalty),
    rangeOfMotion: clamp(metricAvg - (result.primaryFault ? 4 : 0)),
    controlStability: clamp(result.qualityScore - faultPenalty),
    tempoVelocityQuality: clamp(result.totalScore - (result.consistencyScore == null ? 4 : 0)),
    symmetry: clamp(metricAvg - Math.max(0, 8 - result.confidenceScore / 12)),
  };

  const total = clamp(
    subScores.alignment * 0.3 +
      subScores.rangeOfMotion * 0.2 +
      subScores.controlStability * 0.2 +
      subScores.tempoVelocityQuality * 0.15 +
      subScores.symmetry * 0.15
  );

  return {
    total,
    label: movementScoreLabel(total),
    subScores,
  };
}
