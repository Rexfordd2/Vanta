import { arenaProjectionHasPrivateFields } from "@/lib/arena/display-identity";
import { getArenaGameDefinition } from "@/lib/arena/game-pack";
import { rankArenaLeaderboard, type ArenaLeaderboardEntry } from "@/lib/arena/party-ui";
import { buildArenaQrMatrix } from "@/lib/arena/qr";
import type { ArenaMatchType } from "@/lib/arena/types";

export type { ArenaLeaderboardEntry };

export const ARENA_EVENT_FORMATS = ["open_leaderboard", "qualifier_final"] as const;
export type ArenaEventFormat = (typeof ARENA_EVENT_FORMATS)[number];

export const ARENA_EVENT_STATUSES = [
  "lobby",
  "live",
  "final",
  "complete",
  "cancelled",
] as const;
export type ArenaEventStatus = (typeof ARENA_EVENT_STATUSES)[number];

export const ARENA_EVENT_MEMBER_STATUSES = [
  "joined",
  "flagged",
  "disqualified",
  "withdrawn",
] as const;
export type ArenaEventMemberStatus = (typeof ARENA_EVENT_MEMBER_STATUSES)[number];

export const ARENA_EVENT_ACTIONS = [
  "start_game",
  "close_game",
  "flag_attempt",
  "disqualify",
  "advance_finalists",
  "end_event",
  "cancel",
  "set_audio",
] as const;
export type ArenaEventActionType = (typeof ARENA_EVENT_ACTIONS)[number];

export const ARENA_EVENT_JOIN_STATUSES = [
  "ok",
  "already_joined",
  "unauthenticated",
  "invalid",
  "closed",
  "started",
  "full",
  "rate_limited",
] as const;
export type ArenaEventJoinStatus = (typeof ARENA_EVENT_JOIN_STATUSES)[number];

export const ARENA_EVENT_MIN_PLAYERS = 2;
export const ARENA_EVENT_MAX_PLAYERS = 48;
export const ARENA_EVENT_DEFAULT_CAPACITY = 24;
export const ARENA_EVENT_DEFAULT_FINALISTS = 4;
export const ARENA_EVENT_MIN_FINALISTS = 2;
export const ARENA_EVENT_MAX_FINALISTS = 8;
export const ARENA_EVENT_PATH_PREFIX = "/event";
export const ARENA_EVENT_POLL_MS = 4_000;

export type ArenaEventShareCard = {
  shareUrl: string;
  shortCode: string;
  shareText: string;
  qr: { size: number; modules: boolean[][] };
};

export type ArenaEventDisplayView = {
  eventName: string;
  locationLabel: string;
  format: ArenaEventFormat;
  status: ArenaEventStatus;
  game: string;
  phaseLabel: string;
  currentAthlete: string | null;
  currentScore: number | null;
  nextAthlete: string | null;
  leaderboard: ArenaLeaderboardEntry[];
  recordNotification: { label: string; score: number } | null;
  sponsorLabel: string | null;
  venueAudioCues: boolean;
};

export function isArenaEventFormat(value: string): value is ArenaEventFormat {
  return (ARENA_EVENT_FORMATS as readonly string[]).includes(value);
}

export function isArenaEventStatus(value: string): value is ArenaEventStatus {
  return (ARENA_EVENT_STATUSES as readonly string[]).includes(value);
}

export function isArenaEventJoinStatus(value: string): value is ArenaEventJoinStatus {
  return (ARENA_EVENT_JOIN_STATUSES as readonly string[]).includes(value);
}

export function isArenaEventActionType(value: string): value is ArenaEventActionType {
  return (ARENA_EVENT_ACTIONS as readonly string[]).includes(value);
}

export function arenaEventPath(code: string): string {
  return `${ARENA_EVENT_PATH_PREFIX}/${encodeURIComponent(code.trim().toUpperCase())}`;
}

export function arenaEventGameLabel(slug: string): string {
  return getArenaGameDefinition(slug)?.name ?? slug;
}

export function defaultArenaEventWindowIso(now = Date.now()): {
  startsAt: string;
  endsAt: string;
} {
  return {
    startsAt: new Date(now).toISOString(),
    endsAt: new Date(now + 3 * 60 * 60 * 1000).toISOString(),
  };
}

export function isoToDatetimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function datetimeLocalToIso(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function venueAudioCueCopy(enabled: boolean): { label: string; detail: string } {
  if (enabled) {
    return {
      label: "Gameplay cues on",
      detail: "Keep venue volume low. Vanta is not DJ software.",
    };
  }
  return {
    label: "Venue-safe audio",
    detail: "Gameplay cues muted. DJ, lighting, and announcer own the room.",
  };
}

export function buildArenaEventRulesPayload(
  byGame: Record<string, unknown>
): Record<string, unknown> {
  return { byGame };
}

export function readArenaEventRulesByGame(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const byGame = (raw as { byGame?: unknown }).byGame;
  if (!byGame || typeof byGame !== "object" || Array.isArray(byGame)) return {};
  return byGame as Record<string, unknown>;
}

export function arenaEventFormatCopy(format: ArenaEventFormat): {
  label: string;
  detail: string;
} {
  if (format === "qualifier_final") {
    return {
      label: "Qualifier + Final",
      detail: "Everyone posts a qualifier. Host advances the top N, then starts the final.",
    };
  }
  return {
    label: "Open leaderboard",
    detail: "Players compete during the event window. Highest eligible score leads.",
  };
}

export function arenaEventPhaseLabel(input: {
  format: ArenaEventFormat;
  status: ArenaEventStatus;
}): string {
  if (input.format === "qualifier_final") {
    if (input.status === "final") return "Final";
    if (input.status === "complete") return "Final result";
    if (input.status === "live") return "Qualifier";
    return "Qualifier pending";
  }
  if (input.status === "complete") return "Final result";
  if (input.status === "live") return "Open board";
  return "Lobby";
}

export function canJoinArenaEvent(input: {
  status: ArenaEventStatus;
  format: ArenaEventFormat;
  memberCount: number;
  capacity: number;
}): boolean {
  if (input.status === "complete" || input.status === "cancelled") return false;
  if (input.status === "final") return false;
  if (input.memberCount >= input.capacity) return false;
  if (input.status === "lobby" || input.status === "live") return true;
  return false;
}

export function arenaEventJoinAllowsEnter(status: ArenaEventJoinStatus): boolean {
  return status === "ok" || status === "already_joined";
}

export function canStartArenaEventGame(input: {
  memberCount: number;
  status: ArenaEventStatus;
}): boolean {
  return (
    input.memberCount >= ARENA_EVENT_MIN_PLAYERS &&
    input.memberCount <= ARENA_EVENT_MAX_PLAYERS &&
    (input.status === "lobby" || input.status === "live" || input.status === "final")
  );
}

export function matchTypeForArenaEvent(): ArenaMatchType {
  return "event";
}

export function clampArenaEventCapacity(value: number): number {
  if (!Number.isFinite(value)) return ARENA_EVENT_DEFAULT_CAPACITY;
  return Math.min(
    ARENA_EVENT_MAX_PLAYERS,
    Math.max(ARENA_EVENT_MIN_PLAYERS, Math.round(value))
  );
}

export function clampArenaEventFinalists(value: number, memberCount?: number): number {
  const cap = memberCount
    ? Math.min(ARENA_EVENT_MAX_FINALISTS, Math.max(ARENA_EVENT_MIN_FINALISTS, memberCount))
    : ARENA_EVENT_MAX_FINALISTS;
  if (!Number.isFinite(value)) return Math.min(ARENA_EVENT_DEFAULT_FINALISTS, cap);
  return Math.min(cap, Math.max(ARENA_EVENT_MIN_FINALISTS, Math.round(value)));
}

export function sanitizeArenaSponsorLabel(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  return trimmed.slice(0, 40);
}

/** Hosts never write a replacement score. Flag and DQ are the only admin tools. */
export function canHostRewriteCanonicalScore(): false {
  return false;
}

export function isSilentScoreRewriteAction(action: string): boolean {
  return /rewrite|set_score|correct_score|override_score|edit_score/i.test(action);
}

export function pickQualifierFinalists(
  ranked: readonly ArenaLeaderboardEntry[],
  take: number
): ArenaLeaderboardEntry[] {
  const eligible = ranked.filter((row) => row.rank != null && row.score != null);
  return eligible.slice(0, clampArenaEventFinalists(take, eligible.length));
}

export function arenaEventPodium(
  ranked: readonly ArenaLeaderboardEntry[]
): ArenaLeaderboardEntry[] {
  return ranked.filter((row) => row.rank != null && row.rank <= 3 && row.score != null).slice(0, 3);
}

export function arenaEventChampion(
  ranked: readonly ArenaLeaderboardEntry[]
): ArenaLeaderboardEntry | null {
  return ranked.find((row) => row.rank === 1 && row.score != null) ?? null;
}

export function rankEventLeaderboard(
  entries: readonly {
    label: string;
    score: number | null;
    completedAt?: string | null;
    isYou?: boolean;
    seedOrder?: number;
    disqualified?: boolean;
  }[]
): ArenaLeaderboardEntry[] {
  const eligible = entries.filter((row) => !row.disqualified);
  return rankArenaLeaderboard(eligible);
}

export function arenaEventShareCard(shortCode: string, shareUrl: string): ArenaEventShareCard {
  return {
    shareUrl,
    shortCode,
    shareText: `VANTA ARENA\nEvent code ${shortCode}\n${shareUrl}\nNo cash prizes.`,
    qr: buildArenaQrMatrix(shareUrl),
  };
}

export function arenaEventResultShareText(input: {
  eventName: string;
  championLabel: string | null;
  yourPlace: number | null;
  yourScoreLabel: string | null;
}): string {
  const lines = [`VANTA ARENA · ${input.eventName.toUpperCase()}`];
  if (input.championLabel) lines.push(`Champion · ${input.championLabel}`);
  if (input.yourPlace != null) {
    lines.push(
      input.yourScoreLabel
        ? `You · ${input.yourPlace} · ${input.yourScoreLabel}`
        : `You · ${input.yourPlace}`
    );
  }
  lines.push("No cash prizes.");
  return lines.join("\n");
}

export function buildArenaEventDisplayProjection(
  input: ArenaEventDisplayView
): ArenaEventDisplayView {
  const view: ArenaEventDisplayView = {
    eventName: input.eventName,
    locationLabel: input.locationLabel,
    format: input.format,
    status: input.status,
    game: input.game,
    phaseLabel: input.phaseLabel,
    currentAthlete: input.currentAthlete,
    currentScore: input.currentScore,
    nextAthlete: input.nextAthlete,
    leaderboard: input.leaderboard.map((row) => ({
      label: row.label,
      score: row.score,
      rank: row.rank,
    })),
    recordNotification: input.recordNotification,
    sponsorLabel: sanitizeArenaSponsorLabel(input.sponsorLabel),
    venueAudioCues: input.venueAudioCues === true,
  };
  if (arenaProjectionHasPrivateFields(view as unknown as Record<string, unknown>)) {
    throw new Error("Arena event display payload contained private fields.");
  }
  return view;
}
