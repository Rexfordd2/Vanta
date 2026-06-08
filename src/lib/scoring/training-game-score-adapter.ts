import type { AnalysisStatus } from "@/lib/supabase/database.types";
import type {
  TrainingGameScore,
  TrainingGameScoreStatus,
} from "@/types/training-game-score";

export interface TrainingGameScoreCaptureSnapshot {
  id: string;
  sessionId: string;
  movementId: string;
  analysisStatus: AnalysisStatus;
  durationMs: number | null;
  capturedAt: string;
  uploadError: string | null;
}

export interface TrainingGameScoreRepResult {
  repId: string;
  sessionId: string;
  movementId: string;
  capturedAt: string;
  analyzedAt: string;
  totalScore: number;
  primaryFaultName: string | null;
  primaryCueText: string | null;
  metricScores: Array<{ label: string; score: number }>;
  detectedFaults: Array<{ name: string }>;
  recommendedCues: Array<{ athleteCue: string }>;
  videoGrading: {
    velocityScore: number | null;
    repConsistencyScore: number | null;
    tempoSyncScore: number | null;
  } | null;
}

function mapAnalysisStatusToGameScoreStatus(
  status: AnalysisStatus
): TrainingGameScoreStatus {
  if (status === "failed" || status === "grading_failed") return "failed";
  if (status === "queued" || status === "uploaded") return "capturing";
  if (status === "processing" || status === "processed" || status === "grading") {
    return "processing";
  }
  if (
    status === "completed" ||
    status === "published" ||
    status === "needs_review" ||
    status === "graded"
  ) {
    return "complete";
  }
  return "idle";
}

function metricScoreByLabel(
  metrics: TrainingGameScoreRepResult["metricScores"],
  key: string
): number | undefined {
  const hit = metrics.find((metric) =>
    metric.label.toLowerCase().includes(key.toLowerCase())
  );
  return hit?.score;
}

function toFeedbackSummary(result: TrainingGameScoreRepResult): string {
  if (result.primaryCueText) {
    return `Focus on "${result.primaryCueText}" on your next attempt.`;
  }
  if (result.primaryFaultName) {
    return `Main correction area: ${result.primaryFaultName}.`;
  }
  return "Solid effort. Keep your movement quality and consistency high.";
}

export function adaptRepResultToTrainingGameScore(
  userId: string,
  result: TrainingGameScoreRepResult
): TrainingGameScore {
  const corrections = result.detectedFaults.slice(0, 3).map((fault) => fault.name);
  const suggestedExercises = result.recommendedCues
    .slice(0, 3)
    .map((cue) => cue.athleteCue);

  return {
    captureId: result.repId,
    sessionId: result.sessionId,
    userId,
    movementId: result.movementId,
    status: "complete",
    startedAt: result.capturedAt,
    completedAt: result.analyzedAt,
    metrics: {
      totalScore: result.totalScore,
      formScore: metricScoreByLabel(result.metricScores, "form"),
      velocityScore: result.videoGrading?.velocityScore ?? undefined,
      rhythmScore: metricScoreByLabel(result.metricScores, "rhythm"),
      consistencyScore:
        result.videoGrading?.repConsistencyScore ??
        metricScoreByLabel(result.metricScores, "consistency"),
      tempoScore:
        result.videoGrading?.tempoSyncScore ??
        metricScoreByLabel(result.metricScores, "tempo"),
    },
    feedback: {
      summary: toFeedbackSummary(result),
      corrections,
      suggestedExercises,
    },
  };
}

export function adaptRepCaptureSnapshotToTrainingGameScore(
  userId: string,
  capture: TrainingGameScoreCaptureSnapshot
): TrainingGameScore {
  return {
    captureId: capture.id,
    sessionId: capture.sessionId,
    userId,
    movementId: capture.movementId,
    status: mapAnalysisStatusToGameScoreStatus(capture.analysisStatus),
    startedAt: capture.capturedAt,
    durationMs: capture.durationMs ?? undefined,
    metrics: {
      totalScore: 0,
    },
    feedback: {
      summary:
        capture.uploadError ??
        "Capture queued. Scoring data will appear once processing is complete.",
      corrections: [],
      suggestedExercises: [],
    },
  };
}
