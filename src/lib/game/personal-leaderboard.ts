import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";

export type ChallengeAttemptSummary = {
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  createdAt: string;
};

export type PersonalLeaderboardEntry = {
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  bestRhythmScore: number | null;
  bestTempoAccuracy: number | null;
  bestMovementScore: number | null;
  attemptCount: number;
  lastAttemptedAt: string;
  bestSource: ChallengeAttemptSource;
};

export function buildPersonalLeaderboard(
  attempts: ChallengeAttemptSummary[]
): PersonalLeaderboardEntry[] {
  const grouped = new Map<string, PersonalLeaderboardEntry>();

  for (const attempt of attempts) {
    const existing = grouped.get(attempt.challengeSlug);
    const currentScore = attempt.rhythmScore ?? -1;

    if (!existing) {
      grouped.set(attempt.challengeSlug, {
        challengeSlug: attempt.challengeSlug,
        challengeName: attempt.challengeName,
        exerciseType: attempt.exerciseType,
        bestRhythmScore: attempt.rhythmScore,
        bestTempoAccuracy: attempt.tempoAccuracy,
        bestMovementScore: attempt.movementScore,
        attemptCount: 1,
        lastAttemptedAt: attempt.createdAt,
        bestSource: attempt.source,
      });
      continue;
    }

    const existingScore = existing.bestRhythmScore ?? -1;
    const hasBetterScore = currentScore > existingScore;
    const hasNewerAttempt = attempt.createdAt > existing.lastAttemptedAt;

    grouped.set(attempt.challengeSlug, {
      ...existing,
      bestRhythmScore: hasBetterScore ? attempt.rhythmScore : existing.bestRhythmScore,
      bestTempoAccuracy: hasBetterScore ? attempt.tempoAccuracy : existing.bestTempoAccuracy,
      bestMovementScore: hasBetterScore ? attempt.movementScore : existing.bestMovementScore,
      bestSource: hasBetterScore ? attempt.source : existing.bestSource,
      attemptCount: existing.attemptCount + 1,
      lastAttemptedAt: hasNewerAttempt ? attempt.createdAt : existing.lastAttemptedAt,
    });
  }

  return [...grouped.values()].sort((a, b) => {
    const aScore = a.bestRhythmScore ?? -1;
    const bScore = b.bestRhythmScore ?? -1;
    if (bScore !== aScore) return bScore - aScore;
    return b.lastAttemptedAt.localeCompare(a.lastAttemptedAt);
  });
}

export function getChallengeReplayBreakdown(
  attempts: ChallengeAttemptSummary[],
  challengeSlug: string
) {
  const filtered = attempts
    .filter((attempt) => attempt.challengeSlug === challengeSlug)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const latest = filtered.at(-1) ?? null;
  const previous = filtered.length > 1 ? filtered.at(-2) ?? null : null;

  if (!latest) {
    return null;
  }

  return {
    challengeSlug,
    latest,
    previous,
    rhythmDelta:
      latest.rhythmScore != null && previous?.rhythmScore != null
        ? Number((latest.rhythmScore - previous.rhythmScore).toFixed(1))
        : null,
    tempoDelta:
      latest.tempoAccuracy != null && previous?.tempoAccuracy != null
        ? Number((latest.tempoAccuracy - previous.tempoAccuracy).toFixed(1))
        : null,
    movementDelta:
      latest.movementScore != null && previous?.movementScore != null
        ? Number((latest.movementScore - previous.movementScore).toFixed(1))
        : null,
  };
}

