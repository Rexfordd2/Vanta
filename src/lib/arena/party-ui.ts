import { arenaProjectionHasPrivateFields } from "@/lib/arena/display-identity";
import type { ArenaMatchType } from "@/lib/arena/types";

export const ARENA_ROOM_FORMATS = ["score_attack", "head_to_head"] as const;
export type ArenaRoomFormat = (typeof ARENA_ROOM_FORMATS)[number];

export const ARENA_ROOM_STATUSES = [
  "lobby",
  "live",
  "complete",
  "cancelled",
] as const;
export type ArenaRoomStatus = (typeof ARENA_ROOM_STATUSES)[number];

export const ARENA_ROOM_JOIN_STATUSES = [
  "ok",
  "already_joined",
  "unauthenticated",
  "invalid",
  "closed",
  "started",
  "full",
  "rate_limited",
] as const;
export type ArenaRoomJoinStatus = (typeof ARENA_ROOM_JOIN_STATUSES)[number];

export const ARENA_ROOM_MIN_PLAYERS = 2;
export const ARENA_ROOM_MAX_PLAYERS = 12;
export const ARENA_PARTY_PATH_PREFIX = "/party";
export const ARENA_ROOM_POLL_MS = 4_000;
/** Must match the interval in public.arena_room_resolve_turn. */
export const ARENA_ROOM_TURN_TIMEOUT_MS = 300_000;
export const ARENA_PARTY_GAME_SLUG = "react";

export type ArenaPartyShareCard = {
  shareUrl: string;
  shortCode: string;
  shareText: string;
  qr: { size: number; modules: boolean[][] };
};

export type ArenaRoomMemberSeed = {
  athleteId: string;
  seedOrder: number;
};

export type ArenaLeaderboardEntry = {
  label: string;
  score: number | null;
  rank: number | null;
  isYou?: boolean;
  seedOrder?: number;
};

export type ArenaRoomDisplayView = {
  game: string;
  gameSlug: string;
  format: ArenaRoomFormat;
  status: ArenaRoomStatus;
  rulesLabel: string;
  currentAthlete: string | null;
  currentScore: number | null;
  nextAthlete: string | null;
  winnerLabel: string | null;
  leaderboard: ArenaLeaderboardEntry[];
  recordNotification: { label: string; score: number } | null;
};

export function isArenaRoomFormat(value: string): value is ArenaRoomFormat {
  return (ARENA_ROOM_FORMATS as readonly string[]).includes(value);
}

export function isArenaRoomStatus(value: string): value is ArenaRoomStatus {
  return (ARENA_ROOM_STATUSES as readonly string[]).includes(value);
}

export function isArenaRoomJoinStatus(value: string): value is ArenaRoomJoinStatus {
  return (ARENA_ROOM_JOIN_STATUSES as readonly string[]).includes(value);
}

export function arenaPartyPath(code: string): string {
  return `${ARENA_PARTY_PATH_PREFIX}/${encodeURIComponent(code.trim().toUpperCase())}`;
}

export function isArenaDisplayPath(pathname: string): boolean {
  return (
    /\/app\/arena\/room\/[^/]+\/display\/?$/.test(pathname) ||
    /\/app\/arena\/event\/[^/]+\/display\/?$/.test(pathname)
  );
}

export function capacityForArenaRoomFormat(format: ArenaRoomFormat): number {
  return format === "head_to_head" ? 2 : ARENA_ROOM_MAX_PLAYERS;
}

export function matchTypeForArenaRoomFormat(format: ArenaRoomFormat): ArenaMatchType {
  return format === "head_to_head" ? "live_duel" : "group";
}

export function arenaRoomFormatCopy(format: ArenaRoomFormat): {
  label: string;
  detail: string;
} {
  if (format === "head_to_head") {
    return {
      label: "Head to Head",
      detail: "Two competitors. Best valid score wins.",
    };
  }
  return {
    label: "Score Attack",
    detail: "Everyone gets one attempt. Highest valid score wins.",
  };
}

export function canJoinArenaRoom(input: {
  status: ArenaRoomStatus;
  format: ArenaRoomFormat;
  memberCount: number;
  capacity?: number;
}): boolean {
  if (input.status !== "lobby") return false;
  const cap = input.capacity ?? capacityForArenaRoomFormat(input.format);
  return input.memberCount < cap;
}

export function canStartArenaRoom(input: {
  format: ArenaRoomFormat;
  memberCount: number;
}): boolean {
  if (input.format === "head_to_head") {
    return input.memberCount === 2;
  }
  return (
    input.memberCount >= ARENA_ROOM_MIN_PLAYERS &&
    input.memberCount <= ARENA_ROOM_MAX_PLAYERS
  );
}

export function arenaJoinAllowsEnter(status: ArenaRoomJoinStatus): boolean {
  return status === "ok" || status === "already_joined";
}

export type ArenaRoomTurnRecovery = {
  /** ISO time the current turn auto-closes with No Score, or null when no turn is open. */
  deadlineAt: string | null;
  timedOut: boolean;
  canTakeNoScore: boolean;
  canHostSkip: boolean;
};

/**
 * Who may close a stalled turn. Mirrors arena_room_resolve_turn; the database
 * re-checks every rule, this only decides which buttons to show.
 */
export function arenaRoomTurnRecovery(input: {
  roomStatus: ArenaRoomStatus;
  hasCurrentTurn: boolean;
  currentTurnClosed: boolean;
  isYouUp: boolean;
  isHost: boolean;
  turnStartedAt: string | null;
  nowMs: number;
}): ArenaRoomTurnRecovery {
  const open = input.roomStatus === "live" && input.hasCurrentTurn && !input.currentTurnClosed;
  if (!open) {
    return { deadlineAt: null, timedOut: false, canTakeNoScore: false, canHostSkip: false };
  }
  const startedMs = input.turnStartedAt ? Date.parse(input.turnStartedAt) : Number.NaN;
  const deadlineMs = Number.isFinite(startedMs) ? startedMs + ARENA_ROOM_TURN_TIMEOUT_MS : null;
  return {
    deadlineAt: deadlineMs == null ? null : new Date(deadlineMs).toISOString(),
    timedOut: deadlineMs != null && input.nowMs >= deadlineMs,
    canTakeNoScore: input.isYouUp,
    canHostSkip: input.isHost && !input.isYouUp,
  };
}

export function nextArenaRoomTurn(input: {
  members: readonly ArenaRoomMemberSeed[];
  scoredAthleteIds: ReadonlySet<string>;
}): string | null {
  const ordered = [...input.members].sort((a, b) => a.seedOrder - b.seedOrder);
  const waiting = ordered.find((member) => !input.scoredAthleteIds.has(member.athleteId));
  return waiting?.athleteId ?? null;
}

export function rankArenaLeaderboard(
  entries: readonly {
    label: string;
    score: number | null;
    completedAt?: string | null;
    isYou?: boolean;
    seedOrder?: number;
  }[]
): ArenaLeaderboardEntry[] {
  const sorted = [...entries].sort((a, b) => {
    if (a.score == null && b.score == null) {
      return (a.seedOrder ?? 0) - (b.seedOrder ?? 0);
    }
    if (a.score == null) return 1;
    if (b.score == null) return -1;
    if (b.score !== a.score) return b.score - a.score;
    const aAt = a.completedAt ?? "";
    const bAt = b.completedAt ?? "";
    if (aAt !== bAt) return aAt.localeCompare(bAt);
    return (a.seedOrder ?? 0) - (b.seedOrder ?? 0);
  });
  let lastScore: number | null | undefined;
  let lastRank = 0;
  return sorted.map((entry, index) => {
    let rank: number | null = null;
    if (entry.score != null) {
      if (lastScore === entry.score) {
        rank = lastRank;
      } else {
        rank = index + 1;
        lastRank = rank;
        lastScore = entry.score;
      }
    }
    return {
      label: entry.label,
      score: entry.score,
      rank,
      isYou: entry.isYou,
      seedOrder: entry.seedOrder,
    };
  });
}

export function arenaRoomRecordNotification(input: {
  latestLabel: string;
  latestScore: number | null;
  latestAt: string | null;
  others: readonly { score: number | null; completedAt: string | null }[];
}): { label: string; score: number } | null {
  if (input.latestScore == null || !input.latestAt) return null;
  const beaten = input.others.every((row) => {
    if (row.score == null) return true;
    if (!row.completedAt) return true;
    if (row.completedAt >= input.latestAt!) return true;
    return row.score < input.latestScore!;
  });
  return beaten ? { label: input.latestLabel, score: input.latestScore } : null;
}

export function isPrivateArenaDisplayPayload(
  payload: Record<string, unknown>
): boolean {
  return arenaProjectionHasPrivateFields(payload);
}

export type ArenaMemberTurnCopy = "UP NOW" | "ON DECK" | "WAITING" | "DNF" | "NO SCORE" | "IN";

export function arenaMemberTurnCopy(input: {
  isUp: boolean;
  hasScore: boolean;
  isComplete: boolean;
  isNext: boolean;
  hasNoScoreOutcome?: boolean;
}): ArenaMemberTurnCopy {
  if (input.hasScore) return "IN";
  if (input.hasNoScoreOutcome) return "NO SCORE";
  if (input.isComplete) return "DNF";
  if (input.isUp) return "UP NOW";
  if (input.isNext) return "ON DECK";
  return "WAITING";
}

export function arenaPlacementCopy(
  rank: number | null,
  fieldSize: number
): string {
  if (rank == null) return `DNF of ${fieldSize}`;
  const teen = rank % 100;
  const suffix =
    teen >= 11 && teen <= 13
      ? "th"
      : rank % 10 === 1
        ? "st"
        : rank % 10 === 2
          ? "nd"
          : rank % 10 === 3
            ? "rd"
            : "th";
  return `${rank}${suffix} of ${fieldSize}`;
}

export function arenaRecentPartyLine(input: {
  gameLabel: string;
  placement: number | null;
  fieldSize: number;
  myScore: number | null;
}): { title: string; detail: string } {
  const place = arenaPlacementCopy(input.placement, input.fieldSize);
  const score =
    input.myScore == null ? "DNF" : String(input.myScore);
  return {
    title: `${input.gameLabel} · Party`,
    detail: `${place} · ${score}`,
  };
}

export const ARENA_PARTY_UNSCORED_COPY = "Attempt couldn't be scored.";

/**
 * A failed attempt is closed for good. Retry always starts a new attempt:
 * party athletes go back to the room (Play now issues a fresh attempt), solo
 * athletes go back to the game page. Party athletes may also take No score.
 */
export type ArenaFailedAttemptView = {
  ok: true;
  status: "failed";
  message: string;
  retryHref: string;
  roomId: string | null;
  canTakeNoScore: boolean;
};

export function arenaFailedAttemptView(input: {
  gameSlug: string;
  roomId: string | null | undefined;
  message: string;
}): ArenaFailedAttemptView {
  const roomId = input.roomId ?? null;
  return {
    ok: true,
    status: "failed",
    message: input.message,
    retryHref: roomId
      ? `/app/arena/room/${roomId}`
      : `/app/arena/games/${encodeURIComponent(input.gameSlug)}`,
    roomId,
    canTakeNoScore: roomId != null,
  };
}
