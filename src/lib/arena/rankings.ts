import { ARENA_GENERIC_DISPLAY_LABEL, arenaProjectionHasPrivateFields } from "@/lib/arena/display-identity";
import { getArenaGameDefinition } from "@/lib/arena/game-pack";
import { arenaMeasurementLabel, isLeaderboardEligible } from "@/lib/arena/measurement-class";
import { formatArenaBoardScore } from "@/lib/arena/pack-attempt";
import { rankArenaLeaderboard, type ArenaLeaderboardEntry } from "@/lib/arena/party-ui";
import { parseArenaComparableKey } from "@/lib/arena/result-validity";
import type { ArenaMatchType, ArenaMeasurementClass } from "@/lib/arena/types";

export const ARENA_RANKINGS_PATH = "/app/arena/rankings";
export const ARENA_RANKINGS_VIEWS = ["opponents", "event", "records"] as const;
export type ArenaRankingsView = (typeof ARENA_RANKINGS_VIEWS)[number];

/** Shared matches can rank. Solo never creates an opponent board. */
export const ARENA_OPPONENT_MATCH_TYPES: readonly ArenaMatchType[] = [
  "async_duel",
  "live_duel",
  "group",
  "event",
];

function rankingGameLabel(slug: string): string {
  const pack = getArenaGameDefinition(slug);
  if (pack) return pack.name;
  if (slug === "just-lift" || slug.startsWith("just-lift")) return "Just Lift";
  if (slug.startsWith("perfect-rep")) return "Perfect Rep";
  if (slug.startsWith("flight")) return "Flight";
  if (slug.startsWith("launch")) return "Launch";
  if (slug.startsWith("react")) return "React";
  if (slug.startsWith("beat-drop")) return "Beat Drop";
  if (slug.startsWith("metronome")) return "Metronome";
  return "Arena";
}

export type ArenaRankingScope = "opponents" | "room" | "event";

export type ArenaRankableScore = {
  athleteId: string;
  label: string;
  score: number | null;
  measurementClass: ArenaMeasurementClass;
  comparableKey: string;
  completedAt: string | null;
  leaderboardEligible?: boolean;
};

export type ArenaRankingBoard = {
  comparableKey: string;
  gameSlug: string;
  gameLabel: string;
  measurementClass: ArenaMeasurementClass | null;
  measurementLabel: string;
  rulesLabel: string;
  scope: ArenaRankingScope;
  roomId?: string;
  eventId?: string | null;
  entries: ArenaLeaderboardEntry[];
};

export type ArenaComparableDescriptor = {
  gameSlug: string;
  gameLabel: string;
  measurementClass: ArenaMeasurementClass | null;
  measurementLabel: string;
  rulesLabel: string;
};

export function isArenaOpponentMatchType(matchType: ArenaMatchType): boolean {
  return ARENA_OPPONENT_MATCH_TYPES.includes(matchType);
}

export function describeArenaComparableKey(key: string): ArenaComparableDescriptor {
  const parsed = parseArenaComparableKey(key);
  const gameSlug = parsed?.gameSlug ?? "arena";
  const measurementClass = parsed?.measurementClass ?? null;
  const extras = parsed
    ? Object.entries(parsed.extras)
        .filter(([name]) => name !== "path")
        .map(([, value]) => value.replace(/-/g, " "))
        .join(" · ")
    : "";
  const measurementLabel = measurementClass
    ? arenaMeasurementLabel(measurementClass)
    : "Not ranked";
  const rulesLabel = extras
    ? `${measurementLabel} · ${extras}`
    : `${measurementLabel} · same rules`;
  return {
    gameSlug,
    gameLabel: rankingGameLabel(gameSlug),
    measurementClass,
    measurementLabel,
    rulesLabel,
  };
}

export function formatArenaRankingScore(gameSlug: string, score: number | null): string {
  return formatArenaBoardScore(gameSlug, score);
}

/**
 * Rank only when the comparable key already agrees — same game, rules,
 * scoring version, measurement class, and extras. Manual never ranks with
 * camera or hardware even if a caller forgets the key.
 */
export function canRankArenaResults(
  left: Pick<ArenaRankableScore, "comparableKey" | "measurementClass" | "score">,
  right: Pick<ArenaRankableScore, "comparableKey" | "measurementClass" | "score">
): boolean {
  if (left.comparableKey !== right.comparableKey) return false;
  if (left.measurementClass !== right.measurementClass) return false;
  if (left.measurementClass === "manual" || right.measurementClass === "manual") {
    return false;
  }
  if (left.measurementClass === "unavailable" || right.measurementClass === "unavailable") {
    return false;
  }
  return (
    isLeaderboardEligible({ score: left.score, measurementClass: left.measurementClass }) &&
    isLeaderboardEligible({ score: right.score, measurementClass: right.measurementClass })
  );
}

function bestEligibleByAthlete(
  rows: readonly ArenaRankableScore[]
): ArenaRankableScore[] {
  const best = new Map<string, ArenaRankableScore>();
  for (const row of rows) {
    const eligible =
      row.leaderboardEligible ??
      isLeaderboardEligible({ score: row.score, measurementClass: row.measurementClass });
    if (!eligible || row.score == null) continue;
    const current = best.get(row.athleteId);
    if (!current || (current.score ?? -Infinity) < row.score) {
      best.set(row.athleteId, { ...row, leaderboardEligible: true });
    }
  }
  return [...best.values()];
}

export function buildArenaRankingBoard(input: {
  comparableKey: string;
  scope: ArenaRankingScope;
  rows: readonly ArenaRankableScore[];
  viewerId: string;
  roomId?: string;
  eventId?: string | null;
}): ArenaRankingBoard | null {
  const parsed = parseArenaComparableKey(input.comparableKey);
  const eligible = bestEligibleByAthlete(input.rows).filter((row) => {
    if (row.comparableKey !== input.comparableKey) return false;
    if (parsed?.measurementClass && row.measurementClass !== parsed.measurementClass) {
      return false;
    }
    return row.measurementClass !== "manual" && row.measurementClass !== "unavailable";
  });
  if (eligible.length < 2 && input.scope === "opponents") return null;
  if (eligible.length === 0) return null;
  const mixed = eligible.some((row) => !canRankArenaResults(eligible[0]!, row));
  if (mixed) return null;

  const described = describeArenaComparableKey(input.comparableKey);
  const entries = rankArenaLeaderboard(
    eligible.map((row) => ({
      label: row.label.trim() || ARENA_GENERIC_DISPLAY_LABEL,
      score: row.score,
      completedAt: row.completedAt,
      isYou: row.athleteId === input.viewerId,
    }))
  );
  const board: ArenaRankingBoard = {
    comparableKey: input.comparableKey,
    gameSlug: described.gameSlug,
    gameLabel: described.gameLabel,
    measurementClass: described.measurementClass,
    measurementLabel: described.measurementLabel,
    rulesLabel: described.rulesLabel,
    scope: input.scope,
    entries,
  };
  if (input.roomId) board.roomId = input.roomId;
  if (input.eventId) board.eventId = input.eventId;
  if (arenaProjectionHasPrivateFields(board as unknown as Record<string, unknown>)) {
    throw new Error("Arena ranking board contained private fields.");
  }
  return board;
}

export function groupArenaRankingBoards(input: {
  scope: ArenaRankingScope;
  rows: readonly ArenaRankableScore[];
  viewerId: string;
  roomId?: string;
  eventId?: string | null;
}): ArenaRankingBoard[] {
  const keys = [...new Set(input.rows.map((row) => row.comparableKey).filter(Boolean))];
  return keys
    .map((comparableKey) =>
      buildArenaRankingBoard({
        comparableKey,
        scope: input.scope,
        rows: input.rows.filter((row) => row.comparableKey === comparableKey),
        viewerId: input.viewerId,
        roomId: input.roomId,
        eventId: input.eventId,
      })
    )
    .filter((board): board is ArenaRankingBoard => board != null)
    .sort((a, b) => a.gameLabel.localeCompare(b.gameLabel));
}

export function opponentIdsFromSharedMatches(input: {
  viewerId: string;
  players: readonly { matchId: string; athleteId: string; joinStatus?: string }[];
  matches: readonly { id: string; matchType: ArenaMatchType }[];
}): string[] {
  const shared = new Set(
    input.matches.filter((match) => isArenaOpponentMatchType(match.matchType)).map((match) => match.id)
  );
  const ids = new Set<string>();
  for (const player of input.players) {
    if (!shared.has(player.matchId)) continue;
    if (player.athleteId === input.viewerId) continue;
    if (player.joinStatus && player.joinStatus !== "joined") continue;
    ids.add(player.athleteId);
  }
  return [...ids];
}
