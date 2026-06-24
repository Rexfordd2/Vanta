import type { RepResultData } from "@/app/app/actions";
import type { TrainingGameScoreRepResult } from "@/lib/scoring/training-game-score-adapter";
import { isTrainingGameRepReliablyGradable } from "@/lib/scoring/training-game-score-adapter";
import type { GenericAnalysisResult } from "@/types/analysis-result";
import { DEFAULT_MINIMUM_CONFIDENCE_THRESHOLD } from "@/types/capture-session-manifest";

function metricByLabel(
  metrics: Array<{ label: string; score: number }>,
  key: string
): number | undefined {
  const hit = metrics.find((m) => m.label.toLowerCase().includes(key.toLowerCase()));
  return hit?.score;
}

export function isAnalysisReliablyGradable(
  input: Pick<
    GenericAnalysisResult,
    | "confidenceKnown"
    | "confidenceScore"
    | "confidenceLevel"
    | "requiresReview"
    | "rawMetadata"
  > & { metricCount?: number },
  minimumConfidenceThreshold = DEFAULT_MINIMUM_CONFIDENCE_THRESHOLD
): boolean {
  const videoGrading = input.rawMetadata?.videoGrading as
    | { sufficient?: boolean }
    | undefined;
  if (videoGrading?.sufficient === false) return false;
  if (input.confidenceKnown === false) return false;
  if (input.requiresReview && (input.confidenceScore ?? 100) <= minimumConfidenceThreshold) {
    return false;
  }
  if (
    typeof input.confidenceScore === "number" &&
    input.confidenceScore <= minimumConfidenceThreshold
  ) {
    return false;
  }
  if (input.confidenceLevel === "low" && (input.metricCount ?? 0) === 0) {
    return false;
  }
  return true;
}

export function adaptRepResultToGenericAnalysis(
  result: RepResultData | TrainingGameScoreRepResult
): GenericAnalysisResult {
  const videoGrading = result.videoGrading;
  const metricScores = result.metricScores.map((m) => ({
    label: m.label,
    score: m.score,
  }));

  const reliablyGradable = isTrainingGameRepReliablyGradable(
    result as TrainingGameScoreRepResult
  );

  const velocityScore = videoGrading?.velocityScore ?? null;
  const rhythmScore = metricByLabel(metricScores, "rhythm");
  const formScore = metricByLabel(metricScores, "form");

  return {
    repId: result.repId,
    movementId: result.movementId,
    confidenceScore: result.confidenceScore,
    confidenceKnown: result.confidenceKnown ?? true,
    confidenceLevel: result.confidenceLevel,
    confidenceReasons: result.confidenceReasons ?? [],
    requiresReview: result.requiresReview ?? false,
    isReliablyGradable: reliablyGradable,
    formFindings: formScore != null
      ? [{ label: "Form", score: formScore }]
      : [],
    velocityFindings:
      velocityScore != null
        ? [{ label: "Velocity", score: velocityScore }]
        : [{ label: "Velocity", unavailableReason: "Velocity estimate unavailable for this clip." }],
    rhythmFindings:
      rhythmScore != null
        ? [{ label: "Rhythm", score: rhythmScore }]
        : [],
    romControlFindings: [],
    warnings: result.confidenceReasons ?? videoGrading?.insufficientReasons ?? [],
    recommendedFixes: result.recommendedCues?.map((c) => c.athleteCue) ?? [],
    totalScore: reliablyGradable ? result.totalScore : undefined,
    formScore: reliablyGradable ? formScore : undefined,
    rhythmScore: reliablyGradable ? rhythmScore : undefined,
    velocityScore: reliablyGradable ? velocityScore : null,
    tempoScore: reliablyGradable ? videoGrading?.tempoSyncScore ?? null : null,
    consistencyScore: reliablyGradable
      ? videoGrading?.repConsistencyScore ?? null
      : null,
    rawMetadata: {
      videoGrading,
      primaryFaultName: result.primaryFaultName,
      primaryCueText: result.primaryCueText,
    },
  };
}
