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
  confidenceScore?: number;
  confidenceLevel?: "high" | "medium" | "low";
  confidenceKnown?: boolean;
  confidenceReasons?: string[];
  requiresReview?: boolean;
  videoGrading: {
    sufficient?: boolean;
    velocityScore: number | null;
    repConsistencyScore: number | null;
    tempoSyncScore: number | null;
    insufficientReasons?: string[];
  } | null;
}

const LOW_CONFIDENCE_THRESHOLD = 35;

export function isTrainingGameRepReliablyGradable(
  result: TrainingGameScoreRepResult
): boolean {
  if (result.videoGrading?.sufficient === false) return false;
  if (result.confidenceKnown === false) return false;
  if (
    result.requiresReview &&
    typeof result.confidenceScore === "number" &&
    result.confidenceScore <= LOW_CONFIDENCE_THRESHOLD
  ) {
    return false;
  }
  if (
    typeof result.confidenceScore === "number" &&
    result.confidenceScore <= LOW_CONFIDENCE_THRESHOLD
  ) {
    return false;
  }
  if (result.confidenceLevel === "low" && result.metricScores.length === 0) {
    return false;
  }
  return true;
}

function lowConfidenceFeedbackSummary(result: TrainingGameScoreRepResult): string {
  const score =
    result.confidenceKnown && typeof result.confidenceScore === "number"
      ? `Confidence: ${result.confidenceScore}/100 — too low for reliable game scoring.`
      : "Could not confidently grade this clip for game scoring.";
  const reason = result.confidenceReasons?.[0] ?? result.videoGrading?.insufficientReasons?.[0];
  return reason ? `${score} ${reason}` : score;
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
  const reliablyGradable = isTrainingGameRepReliablyGradable(result);

  if (!reliablyGradable) {
    return {
      captureId: result.repId,
      sessionId: result.sessionId,
      userId,
      movementId: result.movementId,
      status: "failed",
      confidence: {
        score: result.confidenceScore,
        level: result.confidenceLevel,
        known: result.confidenceKnown !== false,
        requiresReview: result.requiresReview,
        reasons: result.confidenceReasons ?? result.videoGrading?.insufficientReasons ?? [],
      },
      startedAt: result.capturedAt,
      completedAt: result.analyzedAt,
      metrics: {
        totalScore: 0,
      },
      feedback: {
        summary: lowConfidenceFeedbackSummary(result),
        corrections: result.confidenceReasons?.slice(0, 3) ??
          result.videoGrading?.insufficientReasons?.slice(0, 3) ??
          [],
        suggestedExercises: [
          "Re-record with setup guide — full body in frame, side angle, good lighting.",
          "Upload another clip from farther back.",
        ],
      },
    };
  }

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
    confidence: {
      score: result.confidenceScore,
      level: result.confidenceLevel,
      known: result.confidenceKnown !== false,
      requiresReview: result.requiresReview,
      reasons: result.confidenceReasons ?? [],
    },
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
    confidence: {
      known: false,
      requiresReview: capture.analysisStatus === "needs_review",
      reasons: [],
    },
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
