export type ChallengeAttemptSource =
  | "pose"
  | "velocity"
  | "heuristic"
  | "demo"
  | "unavailable";

export type ChallengeAttemptInput = {
  athleteId: string;
  repAnalysisId?: string | null;
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore?: number | null;
  velocityAvgMps?: number | null;
  fatigueDropPercent?: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  rawOutput?: Record<string, unknown>;
};

export type NormalizedChallengeAttempt = {
  athleteId: string;
  repAnalysisId: string | null;
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore: number | null;
  velocityAvgMps: number | null;
  fatigueDropPercent: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  rawOutput: Record<string, unknown>;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function sanitizeScore(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Number(clamp(value, 0, 100).toFixed(1));
}

function sanitizeVelocity(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  if (value <= 0 || value > 15) return null;
  return Number(value.toFixed(3));
}

function sanitizeFatigue(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Number(clamp(value, 0, 100).toFixed(3));
}

function sanitizeBpm(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 60;
  return Number(clamp(value, 20, 240).toFixed(1));
}

function sanitizeText(value: string, fallback: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function normalizeChallengeAttempt(
  input: ChallengeAttemptInput
): NormalizedChallengeAttempt {
  return {
    athleteId: sanitizeText(input.athleteId, "unknown-athlete"),
    repAnalysisId:
      typeof input.repAnalysisId === "string" && input.repAnalysisId.trim().length > 0
        ? input.repAnalysisId.trim()
        : null,
    challengeSlug: sanitizeText(input.challengeSlug, "unknown-challenge"),
    challengeName: sanitizeText(input.challengeName, "Untitled challenge"),
    exerciseType: sanitizeText(input.exerciseType, "custom_other"),
    targetBpm: sanitizeBpm(input.targetBpm),
    rhythmScore: sanitizeScore(input.rhythmScore),
    tempoAccuracy: sanitizeScore(input.tempoAccuracy),
    movementScore: sanitizeScore(input.movementScore),
    velocityAvgMps: sanitizeVelocity(input.velocityAvgMps),
    fatigueDropPercent: sanitizeFatigue(input.fatigueDropPercent),
    source: input.source,
    confidence: Number(clamp(input.confidence, 0, 1).toFixed(3)),
    rawOutput:
      input.rawOutput && typeof input.rawOutput === "object" ? input.rawOutput : {},
  };
}

