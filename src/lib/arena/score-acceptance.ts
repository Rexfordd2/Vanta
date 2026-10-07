import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";
import {
  resolveCompetitiveResult,
  type ArenaCanonicalAttempt,
  type ArenaMatchContext,
} from "@/lib/arena/game-adapter";
import { canAcceptArenaResults } from "@/lib/arena/lifecycle";
import { buildValidArenaResult, type ValidArenaResult } from "@/lib/arena/result-validity";

export const ARENA_ACCEPTANCE_REASONS = [
  "match_not_accepting",
  "demo_not_competitive",
  "attempt_not_owned",
  "attempt_required",
  "incompatible_game",
  "incompatible_rules",
  "stale_scoring_version",
  "unsupported_source",
  "adapter_missing",
  "invalid_result",
] as const;
export type ArenaAcceptanceReason = (typeof ARENA_ACCEPTANCE_REASONS)[number];

export type AcceptedArenaCompetitionResult = ValidArenaResult & {
  attemptSource: ChallengeAttemptSource;
  confidence: number;
};

export type ArenaAcceptanceOutcome =
  | { ok: true; result: AcceptedArenaCompetitionResult }
  | { ok: false; reason: ArenaAcceptanceReason };

const KNOWN_SOURCES: readonly ChallengeAttemptSource[] = [
  "pose",
  "velocity",
  "heuristic",
  "demo",
  "unavailable",
];

function isKnownSource(value: string): value is ChallengeAttemptSource {
  return (KNOWN_SOURCES as readonly string[]).includes(value);
}

function snapshotString(
  snapshot: Record<string, unknown> | null,
  key: string
): string | null {
  if (!snapshot) return null;
  const value = snapshot[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Server-side score acceptance. Client-supplied scores are ignored.
 * Production competition never accepts demo provenance.
 */
export function acceptCanonicalArenaAttempt(input: {
  athleteId: string;
  match: ArenaMatchContext;
  attempt: ArenaCanonicalAttempt | null;
  /** Ignored. Present so tests can prove forgery cannot win. */
  clientScore?: number | null;
  clientComparableKey?: string | null;
  clientMeasurementClass?: string | null;
}): ArenaAcceptanceOutcome {
  void input.clientScore;
  void input.clientComparableKey;
  void input.clientMeasurementClass;
  if (!canAcceptArenaResults(input.match.status)) {
    return { ok: false, reason: "match_not_accepting" };
  }
  const attempt = input.attempt;
  if (!attempt) {
    return { ok: false, reason: "attempt_required" };
  }
  if (attempt.athleteId !== input.athleteId) {
    return { ok: false, reason: "attempt_not_owned" };
  }
  if (!isKnownSource(attempt.source)) {
    return { ok: false, reason: "unsupported_source" };
  }
  if (attempt.source === "demo") {
    return { ok: false, reason: "demo_not_competitive" };
  }

  const expectedExercise = snapshotString(input.match.rulesSnapshot, "exerciseType");
  if (
    expectedExercise &&
    attempt.exerciseType &&
    expectedExercise !== attempt.exerciseType
  ) {
    return { ok: false, reason: "incompatible_rules" };
  }

  const attemptScoringVersion =
    typeof attempt.rawOutput?.arena === "object" &&
    attempt.rawOutput.arena &&
    !Array.isArray(attempt.rawOutput.arena) &&
    typeof (attempt.rawOutput.arena as Record<string, unknown>).scoringVersion ===
      "string"
      ? String((attempt.rawOutput.arena as Record<string, unknown>).scoringVersion).trim()
      : null;
  if (
    attemptScoringVersion &&
    attemptScoringVersion !== input.match.scoringVersion
  ) {
    return { ok: false, reason: "stale_scoring_version" };
  }

  const resolved = resolveCompetitiveResult(attempt, input.match);
  if (!resolved.ok) {
    return { ok: false, reason: resolved.reason };
  }

  const valid = buildValidArenaResult({
    gameSlug: input.match.gameSlug,
    score: resolved.score,
    measurementClass: resolved.measurementClass,
    scoringVersion: input.match.scoringVersion,
    rulesVersion: input.match.rulesVersion,
    challengeAttemptId: attempt.id,
    repAnalysisId: attempt.repAnalysisId,
    comparableKeyParts: resolved.comparableKeyParts,
  });
  if (!valid.ok) {
    return { ok: false, reason: "invalid_result" };
  }

  return {
    ok: true,
    result: {
      ...valid,
      attemptSource: attempt.source,
      confidence: attempt.confidence,
    },
  };
}

export function clientScoreIsAuthoritative(): false {
  return false;
}
