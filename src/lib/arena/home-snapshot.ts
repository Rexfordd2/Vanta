import type { Route } from "next";
import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";
import { isArenaPackSlug, type ArenaPackSlug } from "@/lib/arena/game-definition";
import { getArenaGameDefinition } from "@/lib/arena/game-pack";
import { arenaPackResultHref } from "@/lib/arena/pack-attempt";
import { arenaUsesHundredPointScoreDisplay } from "@/lib/arena/score-display";

export type ArenaAttemptRecord = {
  id: string;
  challengeSlug: string;
  challengeName: string;
  rhythmScore: number | null;
  movementScore: number | null;
  source: ChallengeAttemptSource;
  createdAt: string;
  rawOutput?: Record<string, unknown> | null;
};

export type ArenaRecordSnapshot = {
  gameLabel: string;
  gameSlug?: ArenaPackSlug;
  score: number;
  href: Route;
};

export type ArenaRecentItem = {
  id: string;
  gameLabel: string;
  gameSlug?: ArenaPackSlug;
  score: number | null;
  createdAt: string;
  href: Route;
};

export type ArenaHomeSnapshot = {
  strongest: ArenaRecordSnapshot | null;
  latest: ArenaRecentItem | null;
  attemptsThisWeek: number;
  recent: ArenaRecentItem[];
  hasHistory: boolean;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const RECENT_LIMIT = 5;

function isCompetitionEligible(source: ChallengeAttemptSource): boolean {
  return source !== "demo" && source !== "unavailable";
}

export function displayAttemptScore(attempt: ArenaAttemptRecord): number | null {
  if (!isCompetitionEligible(attempt.source)) return null;
  const scores = [attempt.rhythmScore, attempt.movementScore].filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value)
  );
  if (scores.length === 0) return null;
  return Math.max(...scores);
}

export function arenaGameLabel(slug: string, fallbackName: string): string {
  if (slug === "metronome-free" || slug.startsWith("metronome")) return "Metronome";
  const pack = getArenaGameDefinition(slug);
  if (pack) return pack.name;
  if (slug.startsWith("just-lift")) return "Just Lift";
  if (slug.startsWith("perfect-rep")) return "Perfect Rep";
  if (slug.startsWith("flight")) return "Flight";
  if (slug.startsWith("launch")) return "Launch";
  if (slug.startsWith("react")) return "React";
  if (slug.startsWith("beat-drop")) return "Beat Drop";
  return fallbackName.trim() || "Arena";
}

export function arenaAttemptHref(attempt: ArenaAttemptRecord): Route {
  const raw = attempt.rawOutput;
  const arena =
    raw && typeof raw === "object" && raw.arena && typeof raw.arena === "object"
      ? (raw.arena as { gameSlug?: unknown })
      : null;
  if (typeof arena?.gameSlug === "string" && isArenaPackSlug(arena.gameSlug)) {
    return arenaPackResultHref(arena.gameSlug, attempt.id);
  }
  const schema =
    raw && typeof raw === "object" && typeof raw.schema === "string" ? raw.schema : null;
  if (schema === "training_game_attempt_v1") {
    return `/app/game-modes/result/${attempt.id}` as Route;
  }
  if (attempt.challengeSlug === "metronome-free" || attempt.challengeSlug.startsWith("metronome")) {
    return "/app/metronome";
  }
  if (attempt.challengeSlug.startsWith("just-lift")) {
    return `/app/game-modes/result/${attempt.id}` as Route;
  }
  return "/app/arena" as Route;
}

export function arenaAttemptGameSlug(attempt: ArenaAttemptRecord): ArenaPackSlug | undefined {
  const raw = attempt.rawOutput;
  const arena =
    raw && typeof raw === "object" && raw.arena && typeof raw.arena === "object"
      ? (raw.arena as { gameSlug?: unknown })
      : null;
  if (typeof arena?.gameSlug === "string" && isArenaPackSlug(arena.gameSlug)) {
    return arena.gameSlug;
  }
  const prefix = attempt.challengeSlug.split(":")[0] ?? "";
  return isArenaPackSlug(prefix) ? prefix : undefined;
}

/** Cross-game "strongest" only compares scores that share the 0–100 scale. */
function sharesHundredPointScale(gameSlug: ArenaPackSlug | undefined): boolean {
  return gameSlug === undefined || arenaUsesHundredPointScoreDisplay(gameSlug);
}

function toRecentItem(attempt: ArenaAttemptRecord): ArenaRecentItem {
  return {
    id: attempt.id,
    gameLabel: arenaGameLabel(attempt.challengeSlug, attempt.challengeName),
    gameSlug: arenaAttemptGameSlug(attempt),
    score: displayAttemptScore(attempt),
    createdAt: attempt.createdAt,
    href: arenaAttemptHref(attempt),
  };
}

export function buildArenaHomeSnapshot(
  attempts: ArenaAttemptRecord[],
  now = new Date()
): ArenaHomeSnapshot {
  const ordered = [...attempts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const recent = ordered.slice(0, RECENT_LIMIT).map(toRecentItem);
  const latest = recent[0] ?? null;

  const weekStart = now.getTime() - WEEK_MS;
  const attemptsThisWeek = ordered.filter(
    (attempt) => Date.parse(attempt.createdAt) >= weekStart
  ).length;

  let strongest: ArenaRecordSnapshot | null = null;
  for (const attempt of ordered) {
    const score = displayAttemptScore(attempt);
    if (score == null) continue;
    const gameSlug = arenaAttemptGameSlug(attempt);
    if (!sharesHundredPointScale(gameSlug)) continue;
    if (strongest == null || score > strongest.score) {
      strongest = {
        gameLabel: arenaGameLabel(attempt.challengeSlug, attempt.challengeName),
        ...(gameSlug ? { gameSlug } : {}),
        score,
        href: arenaAttemptHref(attempt),
      };
    }
  }

  return {
    strongest,
    latest,
    attemptsThisWeek,
    recent,
    hasHistory: ordered.length > 0,
  };
}
