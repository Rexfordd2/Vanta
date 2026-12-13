export type TrainingGameScoreStatus =
  | "idle"
  | "capturing"
  | "processing"
  | "complete"
  | "failed";

export type TrainingGameScore = {
  captureId: string;
  sessionId?: string;
  userId: string;
  movementId?: string;
  gameModeId?: string;
  challengeId?: string;
  status: TrainingGameScoreStatus;
  confidence?: {
    score?: number;
    level?: "high" | "medium" | "low";
    known: boolean;
    requiresReview?: boolean;
    reasons?: string[];
  };
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  videoUrl?: string;
  thumbnailUrl?: string;
  metrics: {
    totalScore: number;
    formScore?: number;
    velocityScore?: number;
    rhythmScore?: number;
    rangeOfMotionScore?: number;
    consistencyScore?: number;
    repCount?: number;
    averageVelocity?: number;
    peakVelocity?: number;
    tempoScore?: number;
  };
  feedback: {
    summary: string;
    corrections: string[];
    suggestedExercises: string[];
  };
  /**
   * Vanta V2 score (behind the V2 flag). Optional, so legacy readers are unaffected.
   * Records its scoring version and profile.
   */
  v2?: import("@/lib/scoring-v2/types").V2ScoreResult;
  timeline?: Array<{
    timestampMs: number;
    repIndex?: number;
    formScore?: number;
    velocity?: number;
    rhythmScore?: number;
    notes?: string[];
  }>;
};
