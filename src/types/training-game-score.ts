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
  timeline?: Array<{
    timestampMs: number;
    repIndex?: number;
    formScore?: number;
    velocity?: number;
    rhythmScore?: number;
    notes?: string[];
  }>;
};
