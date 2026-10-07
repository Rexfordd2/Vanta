import {
  sanitizeArenaRulesSnapshot,
  type ArenaDuelRulesSnapshot,
} from "@/lib/arena/async-duel";
import type { ArenaChallengeUiStatus } from "@/lib/arena/challenge-copy";
import { canAcceptArenaResults, isTerminalArenaMatchStatus } from "@/lib/arena/lifecycle";
import type { ArenaMatchStatus } from "@/lib/arena/types";

export type { ArenaChallengeUiStatus };

export function arenaChallengeUiStatus(input: {
  matchStatus: string;
  inviteStatus?: string | null;
  opponentJoined: boolean;
  iHaveScore: boolean;
  opponentHasScore: boolean;
}): ArenaChallengeUiStatus {
  if (input.matchStatus === "cancelled") return "cancelled";
  if (input.inviteStatus === "expired") return "expired";
  if (input.matchStatus === "complete") return "complete";
  if (!input.opponentJoined) return "sent";
  if (!input.iHaveScore) return "your_turn";
  if (!input.opponentHasScore) return "waiting";
  return "complete";
}

export function canCancelArenaChallenge(input: {
  isCreator: boolean;
  matchStatus: string;
  opponentHasScore: boolean;
}): boolean {
  if (!input.isCreator) return false;
  if (input.opponentHasScore) return false;
  return input.matchStatus === "draft" || input.matchStatus === "open" || input.matchStatus === "active";
}

export function canIssueArenaChallengeFromAttempt(input: {
  source: string;
  score: number | null;
  measurementClass: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (input.source === "demo") {
    return { ok: false, error: "Demo scores cannot start a challenge." };
  }
  if (input.source === "unavailable" || input.measurementClass === "unavailable") {
    return { ok: false, error: "This measurement cannot be used in a challenge." };
  }
  if (input.measurementClass === "manual") {
    return { ok: false, error: "This measurement cannot be used in a challenge." };
  }
  if (input.score == null || !Number.isFinite(input.score)) {
    return { ok: false, error: "Set a legitimate score before challenging someone." };
  }
  return { ok: true };
}

export function lockPlayToChallengeMatch(input: {
  athleteId: string;
  matchStatus: string;
  gameSlug: string;
  rulesSnapshot: unknown;
  playerIds: readonly string[];
  alreadyScored: boolean;
  clientGameSlug?: string | null;
}): { ok: true; rules: ArenaDuelRulesSnapshot } | { ok: false; error: string } {
  if (!input.playerIds.includes(input.athleteId)) {
    return { ok: false, error: "This is not your challenge." };
  }
  if (isTerminalArenaMatchStatus(input.matchStatus as ArenaMatchStatus)) {
    return { ok: false, error: "This challenge is no longer active." };
  }
  if (!canAcceptArenaResults(input.matchStatus as ArenaMatchStatus)) {
    return { ok: false, error: "This challenge is not accepting scores." };
  }
  if (input.alreadyScored) {
    return { ok: false, error: "Your score is already on the board." };
  }
  const rules = sanitizeArenaRulesSnapshot(input.rulesSnapshot);
  if (!rules) {
    return { ok: false, error: "This challenge has no locked rules." };
  }
  if (input.clientGameSlug && input.clientGameSlug !== rules.gameSlug) {
    return { ok: false, error: "This challenge is locked to a different game." };
  }
  if (rules.gameSlug !== input.gameSlug) {
    return { ok: false, error: "This challenge is locked to a different game." };
  }
  return { ok: true, rules };
}
