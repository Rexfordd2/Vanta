/**
 * Phase 4 Party architecture:
 *
 * A Party Room is orchestration over the existing Arena competition engine.
 * It is not a second scoring system, athlete system, or game implementation.
 *
 *   Party Room (lobby / live / complete)
 *     → Arena Match (group Score Attack or live_duel Head to Head)
 *       → existing game adapter
 *         → canonical challenge_attempt
 *           → Phase 2 arena_finalize_match_result (trusted accepted score)
 *             → arena_match_results → room standings
 *
 * Realtime (optional postgres_changes) only transports persisted state.
 * Polling plus a refetch recovers if the socket drops.
 * Play Again inserts a NEW room; completed rooms and accepted scores stay immutable.
 */
import {
  formatArenaRules,
  gameLabelForArenaSlug,
  sanitizeArenaRulesSnapshot,
  type ArenaDuelRulesSnapshot,
} from "@/lib/arena/async-duel";
import { buildArenaQrMatrix } from "@/lib/arena/qr";
import {
  isPrivateArenaDisplayPayload,
  type ArenaLeaderboardEntry,
  type ArenaPartyShareCard,
  type ArenaRoomDisplayView,
  type ArenaRoomFormat,
  type ArenaRoomStatus,
} from "@/lib/arena/party-ui";

export * from "./party-ui";

export function arenaPartyShareCard(shortCode: string, shareUrl: string): ArenaPartyShareCard {
  return {
    shareUrl,
    shortCode,
    shareText: `VANTA ARENA\nRoom code ${shortCode}\n${shareUrl}`,
    qr: buildArenaQrMatrix(shareUrl),
  };
}

export function formatArenaRoomRules(
  rules: ArenaDuelRulesSnapshot | Record<string, unknown> | null
): string {
  if (!rules) return "One attempt each.";
  const snapshot = sanitizeArenaRulesSnapshot(rules);
  return snapshot ? formatArenaRules(snapshot) : "One attempt each.";
}

export function arenaRoomGameLabel(slug: string): string {
  return gameLabelForArenaSlug(slug);
}

export function buildArenaRoomDisplayProjection(input: {
  gameSlug: string;
  format: ArenaRoomFormat;
  status: ArenaRoomStatus;
  rules: ArenaDuelRulesSnapshot | Record<string, unknown> | null;
  currentAthlete: string | null;
  currentScore: number | null;
  nextAthlete: string | null;
  leaderboard: ArenaLeaderboardEntry[];
  recordNotification: { label: string; score: number } | null;
}): ArenaRoomDisplayView {
  const view: ArenaRoomDisplayView = {
    game: arenaRoomGameLabel(input.gameSlug),
    gameSlug: input.gameSlug,
    format: input.format,
    status: input.status,
    rulesLabel: formatArenaRoomRules(input.rules),
    currentAthlete: input.currentAthlete,
    currentScore: input.currentScore,
    nextAthlete: input.nextAthlete,
    winnerLabel:
      input.status === "complete"
        ? (input.leaderboard.find((row) => row.rank === 1)?.label ?? null)
        : null,
    leaderboard: input.leaderboard.map((row) => ({
      label: row.label,
      score: row.score,
      rank: row.rank,
    })),
    recordNotification: input.recordNotification,
  };
  if (isPrivateArenaDisplayPayload(view as unknown as Record<string, unknown>)) {
    throw new Error("Arena display payload contained private fields.");
  }
  return view;
}
