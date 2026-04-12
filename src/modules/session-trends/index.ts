import type { MovementScoringResult } from "@/types/analysis";
import type { SessionScore, TrendScore } from "@/types/scoring";
import { getBand } from "@/types/scoring";
import { selectPrimaryFault } from "@/modules/faults";
import { selectPrimaryCue } from "@/modules/cues";

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function roundScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function calculateConsistencyFromTotals(scores: number[]): number | null {
  if (scores.length < 3) {
    return null;
  }

  const mean = average(scores);
  const variance =
    scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / scores.length;
  const stdDev = Math.sqrt(variance);

  return roundScore(100 - stdDev * 3);
}

export function calculateSessionScore(
  sessionId: string,
  movementId: string,
  reps: MovementScoringResult[]
): SessionScore {
  if (reps.length === 0) {
    throw new Error("Session score requires at least one rep result.");
  }

  const totals = reps.map((rep) => rep.totalScore);
  const qualityScores = reps.map((rep) => rep.qualityScore);
  const outputScores = reps
    .map((rep) => rep.outputScore)
    .filter((score): score is number => score !== null);
  const confidenceScores = reps.map((rep) => rep.confidenceScore);
  const primaryFault = selectPrimaryFault(
    reps.flatMap((rep) => rep.detectedFaults)
  );
  const primaryCue = selectPrimaryCue(
    reps.flatMap((rep) => rep.recommendedCues),
    primaryFault
  );

  const totalScore = roundScore(average(totals));

  return {
    sessionId,
    movementId: movementId as SessionScore["movementId"],
    repCount: reps.length,
    totalScore,
    qualityScore: roundScore(average(qualityScores)),
    outputScore:
      outputScores.length > 0 ? roundScore(average(outputScores)) : null,
    consistencyScore: calculateConsistencyFromTotals(totals),
    confidenceScore: roundScore(average(confidenceScores)),
    band: getBand(totalScore),
    bestScore: Math.max(...totals),
    latestScore: reps[reps.length - 1].totalScore,
    primaryFault,
    primaryCue,
  };
}

export function calculateTrendScore(
  movementId: string,
  sessions: SessionScore[]
): TrendScore {
  if (sessions.length === 0) {
    throw new Error("Trend score requires at least one session.");
  }

  const totals = sessions.map((session) => session.totalScore);
  const baselineScore = sessions[0].totalScore;
  const latestScore = sessions[sessions.length - 1].totalScore;
  const deltaScore = latestScore - baselineScore;
  const averageScore = roundScore(average(totals));
  const direction =
    sessions.length < 2
      ? "insufficient-data"
      : deltaScore >= 5
        ? "improving"
        : deltaScore <= -5
          ? "declining"
          : "steady";

  return {
    movementId: movementId as TrendScore["movementId"],
    sessionCount: sessions.length,
    averageScore,
    latestScore,
    baselineScore,
    deltaScore,
    confidenceScore: roundScore(
      average(sessions.map((session) => session.confidenceScore))
    ),
    band: getBand(latestScore),
    direction,
  };
}
