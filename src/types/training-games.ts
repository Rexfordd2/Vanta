import type { TrainingGameScore } from "@/types/training-game-score";

export type TrainingGameDifficulty = "rookie" | "survivor" | "monster";

export type TrainingGameModeId =
  | "just-lift"
  | "apocalyptic-training"
  | "athletic-trials";

export type TrainingGameCategory =
  | "total"
  | "rhythm"
  | "form"
  | "power"
  | "consistency"
  | "range_of_motion"
  | "rep_count"
  | "survival_readiness"
  | "strength"
  | "conditioning"
  | "completion"
  | "speed"
  | "agility"
  | "reaction"
  | "endurance"
  | "attempt_score"
  | "personal_best"
  | "rank"
  | "percentile";

export type TrainingGameMode = {
  id: TrainingGameModeId;
  slug: string;
  name: string;
  shortDescription: string;
  heroTitle: string;
  heroSubtitle: string;
};

export type TrainingGameChallenge = {
  id: string;
  modeId: TrainingGameModeId;
  slug: string;
  name: string;
  summary: string;
  movementId: string;
  exerciseType: string;
  difficulty: TrainingGameDifficulty;
  targetBpm?: number;
  timeCapSec?: number;
  survivalTarget?: number;
  attributeWeights?: Partial<Record<TrainingGameCategory, number>>;
};

export type TrainingGameAttemptStatus =
  | "capturing"
  | "processing"
  | "complete"
  | "failed";

export type TrainingGameAttempt = {
  attemptId: string;
  userId: string;
  gameModeId: TrainingGameModeId;
  challengeId: string;
  challengeSlug: string;
  repCaptureId?: string;
  repAnalysisId?: string;
  score?: TrainingGameScore;
  totalScore?: number;
  categoryScores?: Partial<Record<TrainingGameCategory, number>>;
  status: TrainingGameAttemptStatus;
  startedAt: string;
  completedAt?: string;
  updatedAt?: string;
};

export type TrainingGameLeaderboardEntry = {
  rank: number;
  userId: string;
  attemptId: string;
  totalScore: number;
  challengeId: string;
  gameModeId: TrainingGameModeId;
  completedAt: string;
  isPersonalBest: boolean;
};

export type TrainingGameResultViewModel = {
  attempt: TrainingGameAttempt;
  mode: TrainingGameMode;
  challenge: TrainingGameChallenge;
  categoryBreakdown: Array<{
    id: TrainingGameCategory;
    label: string;
    value: number | null;
    note?: string;
  }>;
  summary: string;
  corrections: string[];
  suggestedExercises: string[];
  personalBest: number | null;
  currentRank: number | null;
  percentilePlaceholder: number | null;
};
