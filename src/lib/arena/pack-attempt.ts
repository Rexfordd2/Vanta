import type { Route } from "next";
import type {
  ArenaGameDefinition,
  ArenaGameOption,
  ArenaPackSlug,
} from "@/lib/arena/game-definition";
import { isArenaPackSlug } from "@/lib/arena/game-definition";
import {
  buildArenaPackComparableKey,
  getArenaGameDefinition,
  optionForArenaGame,
} from "@/lib/arena/game-pack";
import {
  REACT_GAME_SLUG,
  REACT_ROUND_COUNT,
  type ReactRoundOutcome,
} from "@/lib/arena/react-game";
import {
  COLLAPSE_COURSE_VERSION,
  COLLAPSE_RUN_SECONDS,
  COLLAPSE_RUNNER_SLUG,
} from "@/lib/arena/collapse-runner";
import { MOVE_ON_CUE_SLUG, moveComparableParts } from "@/lib/arena/move-on-cue";
import { ARENA_RULES_VERSION, ARENA_SCORING_VERSION } from "@/lib/arena/types";
import type { ArenaMeasurementClass } from "@/lib/arena/types";

export type ArenaPackMeta = {
  gameSlug: ArenaPackSlug;
  optionId: string | null;
  path: string;
  objective: string;
  loadClass: string;
  exerciseType: string;
  movementId: string;
  gameModeId: string;
  challengeId: string | null;
  targetBpm: number | null;
  matchId: string | null;
  roomId: string | null;
  eventId: string | null;
  comparableKey: string;
  rulesVersion: string;
  scoringVersion: string;
  scoringModel: string;
  hardwareAdapterId: string | null;
};

export type ArenaPackAttemptLike = {
  id: string;
  challengeName: string;
  exerciseType: string;
  rhythmScore: number | null;
  movementScore: number | null;
  rawOutput?: Record<string, unknown> | null;
};

export function arenaPackPlayHref(slug: string, attemptId: string): Route {
  return `/app/arena/games/${slug}/attempt/${attemptId}` as Route;
}

export function arenaPackResultHref(slug: string, attemptId: string): Route {
  return `/app/arena/games/${slug}/result/${attemptId}` as Route;
}

export function packComparableExtra(input: {
  game: ArenaGameDefinition;
  option: ArenaGameOption | null;
  targetBpm?: number | null;
}): Record<string, string | number | null | undefined> {
  const option = input.option;
  switch (input.game.slug) {
    case "perfect-rep":
      return { movement: option?.exerciseType ?? option?.movementId ?? "movement" };
    case "flight":
      return {
        movement: option?.movementId ?? "jump",
        component: option?.id ?? "takeoff",
      };
    case "launch":
      return {
        movement: option?.movementId ?? "sprint",
        component: option?.id ?? "first-step",
      };
    case "beat-drop":
      return {
        movement: option?.exerciseType ?? "squat",
        objective: "rhythm",
        ...(input.targetBpm != null ? { bpm: input.targetBpm } : {}),
      };
    case "react":
      return { rounds: REACT_ROUND_COUNT };
    case "collapse-runner":
      return collapseComparableParts();
    case MOVE_ON_CUE_SLUG:
      return moveComparableParts();
    default:
      return {
        movement: option?.exerciseType ?? "movement",
      };
  }
}

export function collapseComparableParts(): { course: string; seconds: number } {
  return { course: COLLAPSE_COURSE_VERSION, seconds: COLLAPSE_RUN_SECONDS };
}

export function defaultPackMeasurementClass(slug: string): ArenaMeasurementClass {
  return slug === REACT_GAME_SLUG ? "local_device" : "camera_estimated";
}

export function buildArenaPackMeta(input: {
  gameSlug: ArenaPackSlug;
  optionId?: string | null;
  matchId?: string | null;
  roomId?: string | null;
  eventId?: string | null;
  targetBpm?: number | null;
  measurementClass?: ArenaMeasurementClass;
}): ArenaPackMeta | null {
  const game = getArenaGameDefinition(input.gameSlug);
  if (!game || game.availability !== "live") return null;
  const option =
    game.options.length === 0
      ? null
      : optionForArenaGame(game.slug, input.optionId ?? game.options[0]!.id);
  if (game.options.length > 0 && !option) return null;

  const measurementClass = input.measurementClass ?? defaultPackMeasurementClass(game.slug);
  const targetBpm =
    game.slug === "beat-drop"
      ? (input.targetBpm ?? 60)
      : (input.targetBpm ?? null);
  const comparableKey = buildArenaPackComparableKey({
    gameSlug: game.slug,
    measurementClass,
    extra: packComparableExtra({ game, option, targetBpm }),
  });

  return {
    gameSlug: game.slug,
    optionId: option?.id ?? null,
    path:
      game.slug === REACT_GAME_SLUG
        ? "react"
        : game.slug === COLLAPSE_RUNNER_SLUG || game.slug === MOVE_ON_CUE_SLUG
          ? "live_movement"
          : "pack",
    objective:
      game.slug === REACT_GAME_SLUG
        ? "reaction"
        : game.slug === COLLAPSE_RUNNER_SLUG
          ? "escape"
          : game.slug === MOVE_ON_CUE_SLUG
            ? "reaction"
            : game.scoringField === "rhythm"
            ? "rhythm"
            : "technique",
    loadClass: "bodyweight",
    exerciseType: option?.exerciseType ?? (game.slug === REACT_GAME_SLUG ? "reaction" : game.slug),
    movementId: option?.movementId ?? "landing-mechanics",
    gameModeId:
      option?.gameModeId ??
      (game.slug === "beat-drop"
        ? "just-lift"
        : game.slug === COLLAPSE_RUNNER_SLUG
          ? "apocalyptic-training"
          : game.slug),
    challengeId: option?.challengeId ?? null,
    targetBpm,
    matchId: input.matchId ?? null,
    roomId: input.roomId ?? null,
    eventId: input.eventId ?? null,
    comparableKey,
    rulesVersion: ARENA_RULES_VERSION,
    scoringVersion: ARENA_SCORING_VERSION,
    scoringModel: game.scoringModel,
    hardwareAdapterId: null,
  };
}

export function rulesFromPackMeta(meta: ArenaPackMeta) {
  return {
    gameSlug: meta.gameSlug,
    path: meta.path,
    objective: meta.objective,
    loadClass: meta.loadClass,
    exerciseType: meta.exerciseType,
    optionId: meta.optionId,
    targetBpm: meta.targetBpm,
    challengeId: meta.challengeId,
    comparableKey: meta.comparableKey,
  };
}

export function parseArenaPackMeta(raw: Record<string, unknown> | null | undefined): ArenaPackMeta | null {
  const arena = raw?.arena;
  const row =
    arena && typeof arena === "object" && !Array.isArray(arena)
      ? (arena as Record<string, unknown>)
      : raw;
  if (!row) return null;
  if (typeof row.gameSlug !== "string" || !isArenaPackSlug(row.gameSlug)) return null;
  if (row.gameSlug === "just-lift") return null;
  const rebuilt = buildArenaPackMeta({
    gameSlug: row.gameSlug,
    optionId: typeof row.optionId === "string" ? row.optionId : null,
    matchId: typeof row.matchId === "string" ? row.matchId : null,
    roomId: typeof row.roomId === "string" ? row.roomId : null,
    eventId: typeof row.eventId === "string" ? row.eventId : null,
    targetBpm: typeof row.targetBpm === "number" ? row.targetBpm : null,
    measurementClass:
      row.measurementClass === "local_device" ||
      row.measurementClass === "camera_estimated" ||
      row.measurementClass === "camera_verified" ||
      row.measurementClass === "connected_hardware" ||
      row.measurementClass === "manual" ||
      row.measurementClass === "unavailable"
        ? row.measurementClass
        : undefined,
  });
  if (!rebuilt) return null;
  return {
    ...rebuilt,
    comparableKey:
      typeof row.comparableKey === "string" && row.comparableKey.trim()
        ? row.comparableKey.trim()
        : rebuilt.comparableKey,
    challengeId: typeof row.challengeId === "string" ? row.challengeId : rebuilt.challengeId,
    movementId: typeof row.movementId === "string" ? row.movementId : rebuilt.movementId,
    gameModeId: typeof row.gameModeId === "string" ? row.gameModeId : rebuilt.gameModeId,
    matchId: typeof row.matchId === "string" ? row.matchId : null,
    roomId: typeof row.roomId === "string" ? row.roomId : null,
    eventId: typeof row.eventId === "string" ? row.eventId : rebuilt.eventId,
  };
}

export function pickArenaPackScore(input: {
  gameSlug: ArenaPackSlug;
  rhythmScore: number | null;
  movementScore: number | null;
  rankingScore?: number | null;
}): number | null {
  if (input.gameSlug === REACT_GAME_SLUG || input.gameSlug === MOVE_ON_CUE_SLUG) {
    return input.rankingScore ?? input.movementScore;
  }
  const game = getArenaGameDefinition(input.gameSlug);
  if (game?.scoringField === "rhythm") return input.rhythmScore;
  return input.movementScore;
}

export function findPreviousPackBest(input: {
  attempts: readonly ArenaPackAttemptLike[];
  comparableKey: string;
  excludeAttemptId: string;
}): { attemptId: string; score: number } | null {
  let best: { attemptId: string; score: number } | null = null;
  for (const attempt of input.attempts) {
    if (attempt.id === input.excludeAttemptId) continue;
    const meta = parseArenaPackMeta(attempt.rawOutput ?? null);
    if (!meta || meta.comparableKey !== input.comparableKey) continue;
    const score = pickArenaPackScore({
      gameSlug: meta.gameSlug,
      rhythmScore: attempt.rhythmScore,
      movementScore: attempt.movementScore,
    });
    if (score == null) continue;
    if (!best || score > best.score) {
      best = { attemptId: attempt.id, score };
    }
  }
  return best;
}

export function packPersonalBestStatus(input: {
  score: number | null;
  previousBest: number | null;
}): "new_pr" | "tied_pr" | "first" | "below_pr" | "no_score" {
  if (input.score == null) return "no_score";
  if (input.previousBest == null) return "first";
  if (input.score > input.previousBest) return "new_pr";
  if (input.score === input.previousBest) return "tied_pr";
  return "below_pr";
}

export function sanitizeReactRounds(raw: unknown): ReactRoundOutcome[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const rounds: ReactRoundOutcome[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    const delayMs = row.delayMs;
    if (typeof delayMs !== "number" || !Number.isFinite(delayMs) || delayMs < 0) return null;
    if (row.status === "false_start") {
      rounds.push({ status: "false_start", delayMs });
      continue;
    }
    if (row.status !== "valid") return null;
    const reactionMs = row.reactionMs;
    if (typeof reactionMs !== "number" || !Number.isFinite(reactionMs) || reactionMs < 0) {
      return null;
    }
    if (reactionMs > 8_000) return null;
    rounds.push({ status: "valid", delayMs, reactionMs });
  }
  return rounds;
}

export function packAttemptName(game: ArenaGameDefinition, option: ArenaGameOption | null): string {
  if (!option) return game.name;
  return `${game.name} · ${option.label}`;
}

export function formatArenaBoardScore(gameSlug: string, score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return "—";
  if (gameSlug === REACT_GAME_SLUG || gameSlug === MOVE_ON_CUE_SLUG) {
    const medianMs = Math.max(0, Math.round(1_000 - score));
    return `${medianMs.toLocaleString("en-US")} ms`;
  }
  if (gameSlug === COLLAPSE_RUNNER_SLUG) return `${Math.round(score).toLocaleString("en-US")} pts`;
  return Number.isInteger(score)
    ? score.toLocaleString("en-US")
    : score.toLocaleString("en-US", { maximumFractionDigits: 1 });
}
