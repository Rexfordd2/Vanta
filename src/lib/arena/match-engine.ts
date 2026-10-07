import { asyncDuelOutcome, type ArenaDuelOutcome } from "@/lib/arena/async-duel";
import {
  acceptCanonicalArenaAttempt,
  type AcceptedArenaCompetitionResult,
  type ArenaAcceptanceReason,
} from "@/lib/arena/score-acceptance";
import type { ArenaCanonicalAttempt, ArenaMatchContext } from "@/lib/arena/game-adapter";
import {
  isAllowedArenaMatchTransition,
  isTerminalArenaMatchStatus,
} from "@/lib/arena/lifecycle";
import type { ArenaMatchStatus, ArenaMatchType } from "@/lib/arena/types";
import { ARENA_RULES_VERSION, ARENA_SCORING_VERSION } from "@/lib/arena/types";

export type EnginePlayer = {
  athleteId: string;
  joinStatus: "invited" | "joined" | "declined" | "forfeited";
  result: AcceptedArenaCompetitionResult | null;
};

export type EngineMatch = {
  id: string;
  createdBy: string;
  context: ArenaMatchContext;
  players: EnginePlayer[];
  invite: EngineInvite | null;
};

export type EngineInvite = {
  tokenHash: string;
  status: "pending" | "redeemed" | "expired" | "revoked";
  createdBy: string;
  expiresAtMs: number;
  redeemedBy: string | null;
};

function contextFrom(
  partial: Partial<ArenaMatchContext> & { gameSlug: string }
): ArenaMatchContext {
  return {
    gameSlug: partial.gameSlug,
    matchType: partial.matchType ?? "solo",
    status: partial.status ?? "draft",
    scoringVersion: partial.scoringVersion ?? ARENA_SCORING_VERSION,
    rulesVersion: partial.rulesVersion ?? ARENA_RULES_VERSION,
    rulesSnapshot: partial.rulesSnapshot ?? {},
  };
}

export function createEngineSoloMatch(input: {
  athleteId: string;
  gameSlug: string;
  rulesSnapshot?: Record<string, unknown> | null;
}): EngineMatch {
  const match: EngineMatch = {
    id: `solo-${input.athleteId}`,
    createdBy: input.athleteId,
    context: contextFrom({
      gameSlug: input.gameSlug,
      matchType: "solo",
      status: "draft",
      rulesSnapshot: input.rulesSnapshot ?? {},
    }),
    players: [],
    invite: null,
  };
  transitionEngineMatch(match, "active");
  match.players.push({
    athleteId: input.athleteId,
    joinStatus: "joined",
    result: null,
  });
  return match;
}

export function createEngineAsyncDuel(input: {
  challengerId: string;
  gameSlug: string;
  tokenHash: string;
  expiresAtMs: number;
  rulesSnapshot?: Record<string, unknown> | null;
}): EngineMatch {
  const match: EngineMatch = {
    id: `duel-${input.challengerId}`,
    createdBy: input.challengerId,
    context: contextFrom({
      gameSlug: input.gameSlug,
      matchType: "async_duel",
      status: "draft",
      rulesSnapshot: input.rulesSnapshot ?? {},
    }),
    players: [
      { athleteId: input.challengerId, joinStatus: "joined", result: null },
    ],
    invite: {
      tokenHash: input.tokenHash,
      status: "pending",
      createdBy: input.challengerId,
      expiresAtMs: input.expiresAtMs,
      redeemedBy: null,
    },
  };
  transitionEngineMatch(match, "open");
  return match;
}

export function transitionEngineMatch(match: EngineMatch, to: ArenaMatchStatus): void {
  if (!isAllowedArenaMatchTransition(match.context.status, to)) {
    throw new Error(`illegal arena match transition: ${match.context.status} -> ${to}`);
  }
  match.context.status = to;
}

export function cancelEngineMatch(match: EngineMatch): void {
  transitionEngineMatch(match, "cancelled");
}

export function redeemEngineInvite(
  match: EngineMatch,
  input: { viewerId: string; tokenHash: string; nowMs: number }
): "ok" | "already_redeemed" | "replay" | "invalid" | "expired" | "revoked" | "closed" | "self" {
  const invite = match.invite;
  if (!invite || invite.tokenHash !== input.tokenHash) return "invalid";
  if (invite.status === "revoked") return "revoked";
  if (invite.status === "redeemed") {
    return invite.redeemedBy === input.viewerId ? "already_redeemed" : "replay";
  }
  if (invite.status !== "pending" || invite.expiresAtMs <= input.nowMs) {
    invite.status = "expired";
    return "expired";
  }
  if (isTerminalArenaMatchStatus(match.context.status)) return "closed";
  if (match.createdBy === input.viewerId) return "self";
  const existing = match.players.find((player) => player.athleteId === input.viewerId);
  if (existing) {
    existing.joinStatus = "joined";
  } else {
    match.players.push({
      athleteId: input.viewerId,
      joinStatus: "joined",
      result: null,
    });
  }
  invite.status = "redeemed";
  invite.redeemedBy = input.viewerId;
  if (match.context.status === "open") {
    transitionEngineMatch(match, "active");
  }
  return "ok";
}

export function submitEngineAttempt(
  match: EngineMatch,
  input: { athleteId: string; attempt: ArenaCanonicalAttempt; clientScore?: number | null }
): { ok: true; result: AcceptedArenaCompetitionResult } | { ok: false; reason: ArenaAcceptanceReason | "not_participant" | "duplicate" } {
  const player = match.players.find(
    (row) => row.athleteId === input.athleteId && row.joinStatus === "joined"
  );
  if (!player) return { ok: false, reason: "not_participant" };
  if (player.result) return { ok: false, reason: "duplicate" };

  const accepted = acceptCanonicalArenaAttempt({
    athleteId: input.athleteId,
    match: match.context,
    attempt: input.attempt,
    clientScore: input.clientScore,
  });
  if (!accepted.ok) return accepted;
  player.result = accepted.result;

  if (match.context.matchType === "solo") {
    transitionEngineMatch(match, "complete");
  } else if (match.context.matchType === "async_duel") {
    const joined = match.players.filter((row) => row.joinStatus === "joined");
    if (joined.length >= 2 && joined.every((row) => row.result)) {
      transitionEngineMatch(match, "complete");
    }
  }
  return accepted;
}

export function engineDuelOutcome(
  match: EngineMatch,
  athleteId: string
): ArenaDuelOutcome | null {
  if (match.context.matchType !== "async_duel") return null;
  const me = match.players.find((row) => row.athleteId === athleteId);
  const opponent = match.players.find((row) => row.athleteId !== athleteId);
  if (!me || !opponent) return null;
  return asyncDuelOutcome(me.result?.score ?? null, opponent.result?.score ?? null);
}

export function isEngineMatchType(value: string): value is ArenaMatchType {
  return value === "solo" || value === "async_duel";
}
