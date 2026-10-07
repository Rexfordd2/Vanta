import { isLeaderboardEligible } from "@/lib/arena/measurement-class";
import {
  ARENA_MEASUREMENT_CLASSES,
  ARENA_RULES_VERSION,
  ARENA_SCORING_VERSION,
  type ArenaMeasurementClass,
} from "@/lib/arena/types";

export type ArenaResultDraft = {
  gameSlug: string;
  score: number | null;
  measurementClass: ArenaMeasurementClass;
  scoringVersion?: string;
  rulesVersion?: string;
  challengeAttemptId?: string | null;
  repAnalysisId?: string | null;
  comparableKeyParts?: Record<string, string | number | null | undefined>;
  completedAt?: string;
};

export type ValidArenaResult = {
  ok: true;
  gameSlug: string;
  score: number | null;
  measurementClass: ArenaMeasurementClass;
  scoringVersion: string;
  rulesVersion: string;
  challengeAttemptId: string | null;
  repAnalysisId: string | null;
  comparableKey: string;
  completedAt: string;
  leaderboardEligible: boolean;
};

const KEY_PART_MAX = 80;

function sanitizeKeyPart(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(0, KEY_PART_MAX);
}

export function buildArenaComparableKey(input: {
  gameSlug: string;
  rulesVersion: string;
  scoringVersion: string;
  measurementClass: ArenaMeasurementClass;
  extra?: Record<string, string | number | null | undefined>;
}): string {
  const parts = [
    sanitizeKeyPart(input.gameSlug),
    sanitizeKeyPart(input.rulesVersion),
    sanitizeKeyPart(input.scoringVersion),
    input.measurementClass,
  ];
  if (input.extra) {
    for (const [key, raw] of Object.entries(input.extra).sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      if (raw == null || raw === "") continue;
      parts.push(`${sanitizeKeyPart(key)}=${sanitizeKeyPart(String(raw))}`);
    }
  }
  return parts.join("|");
}

/**
 * Build a persistable Arena result. Missing measurements become unavailable
 * with a null score — never a fabricated 0.
 */
export function buildValidArenaResult(
  draft: ArenaResultDraft
): ValidArenaResult | { ok: false; reason: string } {
  const gameSlug = draft.gameSlug.trim();
  if (!gameSlug) {
    return { ok: false, reason: "game_required" };
  }

  const scoringVersion = (draft.scoringVersion ?? ARENA_SCORING_VERSION).trim();
  const rulesVersion = (draft.rulesVersion ?? ARENA_RULES_VERSION).trim();
  if (!scoringVersion || !rulesVersion) {
    return { ok: false, reason: "version_required" };
  }

  let score = draft.score;
  let measurementClass = draft.measurementClass;

  if (score != null && !Number.isFinite(score)) {
    score = null;
  }
  if (score != null && score < 0) {
    score = null;
  }

  if (measurementClass === "unavailable" || score == null) {
    if (measurementClass !== "manual") {
      measurementClass = score == null ? "unavailable" : measurementClass;
    }
    if (measurementClass === "unavailable") {
      score = null;
    }
  }

  const completedAt = draft.completedAt ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(completedAt))) {
    return { ok: false, reason: "completion_time_required" };
  }

  const comparableKey = buildArenaComparableKey({
    gameSlug,
    rulesVersion,
    scoringVersion,
    measurementClass,
    extra: draft.comparableKeyParts,
  });

  return {
    ok: true,
    gameSlug,
    score,
    measurementClass,
    scoringVersion,
    rulesVersion,
    challengeAttemptId: draft.challengeAttemptId ?? null,
    repAnalysisId: draft.repAnalysisId ?? null,
    comparableKey,
    completedAt,
    leaderboardEligible: isLeaderboardEligible({ score, measurementClass }),
  };
}

export function isValidArenaResult(draft: ArenaResultDraft): boolean {
  return buildValidArenaResult(draft).ok === true;
}

function isArenaMeasurementClass(value: string): value is ArenaMeasurementClass {
  return (ARENA_MEASUREMENT_CLASSES as readonly string[]).includes(value);
}

export function parseArenaComparableKey(key: string): {
  gameSlug: string;
  rulesVersion: string;
  scoringVersion: string;
  measurementClass: ArenaMeasurementClass | null;
  extras: Record<string, string>;
} | null {
  const parts = key.split("|").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 4) return null;
  const [gameSlug, rulesVersion, scoringVersion, classPart, ...rest] = parts;
  if (!gameSlug || !rulesVersion || !scoringVersion) return null;
  const extras: Record<string, string> = {};
  for (const item of rest) {
    const eq = item.indexOf("=");
    if (eq <= 0) continue;
    extras[item.slice(0, eq)] = item.slice(eq + 1);
  }
  return {
    gameSlug,
    rulesVersion,
    scoringVersion,
    measurementClass: isArenaMeasurementClass(classPart) ? classPart : null,
    extras,
  };
}
