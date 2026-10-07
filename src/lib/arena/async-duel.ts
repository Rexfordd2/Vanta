import { arenaProjectionHasPrivateFields } from "@/lib/arena/display-identity";
import { ARENA_SHORT_CODE_LENGTH, hashArenaSecret } from "@/lib/arena/invite-secrets";
import {
  isJustLiftLoadClass,
  isJustLiftObjective,
  isJustLiftPath,
  JUST_LIFT_GAME_SLUG,
  JUST_LIFT_LOAD_COPY,
  JUST_LIFT_OBJECTIVE_COPY,
  justLiftMeasurementLabel,
} from "@/lib/arena/just-lift";
import { isArenaPackSlug } from "@/lib/arena/game-definition";
import { getArenaGameDefinition } from "@/lib/arena/game-pack";
import { REACT_GAME_SLUG } from "@/lib/arena/react-game";
import type { ArenaMeasurementClass } from "@/lib/arena/types";
import { hashInvitationToken } from "@/lib/auth/invitation-token";

export const ARENA_CHALLENGE_PATH_PREFIX = "/challenge";
export const ARENA_CHALLENGE_EXPIRES_MS = 7 * 24 * 60 * 60 * 1000;

export const ARENA_REDEEM_STATUSES = [
  "ok",
  "already_redeemed",
  "replay",
  "self",
  "invalid",
  "expired",
  "revoked",
  "closed",
  "unauthenticated",
] as const;
export type ArenaRedeemStatus = (typeof ARENA_REDEEM_STATUSES)[number];

export type ArenaDuelRulesSnapshot = {
  gameSlug: string;
  path: string;
  objective: string;
  loadClass: string;
  exerciseType: string;
  optionId: string | null;
  targetBpm: number | null;
  challengeId: string | null;
  comparableKey: string;
};

export type ArenaShareCard = {
  challengerLabel: string;
  gameLabel: string;
  scoreToBeat: number | null;
  measurementLabel: string | null;
  rulesLabel: string;
  expiresAt: string | null;
  headline: string;
  body: string;
};

export type ArenaDuelOutcome = "win" | "loss" | "tie";

export function isArenaRedeemStatus(value: string): value is ArenaRedeemStatus {
  return (ARENA_REDEEM_STATUSES as readonly string[]).includes(value);
}

export function hashArenaJoinSecret(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === ARENA_SHORT_CODE_LENGTH) {
    return hashArenaSecret(trimmed);
  }
  return hashInvitationToken(trimmed);
}

export function arenaChallengePath(secret: string): string {
  return `${ARENA_CHALLENGE_PATH_PREFIX}/${encodeURIComponent(secret.trim())}`;
}

export function gameLabelForArenaSlug(slug: string): string {
  const pack = getArenaGameDefinition(slug);
  if (pack) return pack.name;
  if (slug === JUST_LIFT_GAME_SLUG || slug.startsWith("just-lift")) return "Just Lift";
  if (slug.startsWith("perfect-rep")) return "Perfect Rep";
  if (slug.startsWith("flight")) return "Flight";
  if (slug.startsWith("launch")) return "Launch";
  if (slug.startsWith("react")) return "React";
  if (slug.startsWith("beat-drop")) return "Beat Drop";
  if (slug.startsWith("metronome")) return "Metronome";
  return "Arena";
}

export function formatArenaScore(score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return "—";
  return Number.isInteger(score)
    ? score.toLocaleString("en-US")
    : score.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export function formatArenaRules(rules: ArenaDuelRulesSnapshot | null): string {
  if (!rules) return "Same rules as the posted score.";
  if (rules.gameSlug === REACT_GAME_SLUG) {
    return "5 rounds · median of valid taps";
  }
  const movement = rules.exerciseType
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  if (rules.gameSlug === JUST_LIFT_GAME_SLUG && isJustLiftObjective(rules.objective) && isJustLiftLoadClass(rules.loadClass)) {
    const parts = [
      movement,
      JUST_LIFT_OBJECTIVE_COPY[rules.objective].label,
      JUST_LIFT_LOAD_COPY[rules.loadClass].label,
    ];
    if (rules.objective === "rhythm" && rules.targetBpm != null && rules.targetBpm > 0) {
      parts.push(`${rules.targetBpm} BPM`);
    }
    return parts.join(" · ");
  }
  const game = gameLabelForArenaSlug(rules.gameSlug);
  if (rules.gameSlug === "beat-drop") {
    return [game, movement, "Rhythm"].join(" · ");
  }
  return [game, movement].filter(Boolean).join(" · ");
}

export function buildArenaShareCard(input: {
  challengerLabel: string;
  gameSlug: string;
  scoreToBeat: number | null;
  measurementClass?: ArenaMeasurementClass | null;
  rules?: ArenaDuelRulesSnapshot | null;
  expiresAt?: string | null;
}): ArenaShareCard {
  const gameLabel = gameLabelForArenaSlug(input.gameSlug);
  const scoreLine =
    input.scoreToBeat == null
      ? "Score to beat: not scored"
      : `Score to beat: ${formatArenaScore(input.scoreToBeat)}`;
  const named =
    input.challengerLabel.trim() &&
    input.challengerLabel.trim() !== "Athlete";
  const intro = named
    ? `${input.challengerLabel.trim()} challenged you.`
    : "A Vanta athlete challenged you.";
  return {
    challengerLabel: named ? input.challengerLabel.trim() : "Athlete",
    gameLabel,
    scoreToBeat: input.scoreToBeat,
    measurementLabel: input.measurementClass
      ? justLiftMeasurementLabel(input.measurementClass)
      : null,
    rulesLabel: formatArenaRules(input.rules ?? null),
    expiresAt: input.expiresAt ?? null,
    headline: "You've been challenged",
    body: [intro, scoreLine, "Think you can beat it?"].join("\n\n"),
  };
}

export function arenaShareCardText(card: ArenaShareCard): string {
  return [card.headline, "", card.body].join("\n");
}

export function isPrivateArenaSharePayload(
  payload: Record<string, unknown>
): boolean {
  return arenaProjectionHasPrivateFields(payload);
}

export function canViewPrivateArenaMatch(
  viewerId: string,
  playerIds: readonly string[]
): boolean {
  return playerIds.includes(viewerId);
}

export function asyncDuelOutcome(
  myScore: number | null,
  opponentScore: number | null
): ArenaDuelOutcome {
  if (myScore == null && opponentScore == null) return "tie";
  if (myScore == null) return "loss";
  if (opponentScore == null) return "win";
  if (myScore > opponentScore) return "win";
  if (myScore < opponentScore) return "loss";
  return "tie";
}

export function sanitizeArenaRulesSnapshot(
  raw: unknown
): ArenaDuelRulesSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.gameSlug !== "string" || !row.gameSlug.trim()) return null;
  const gameSlug = row.gameSlug.trim();
  if (!isArenaPackSlug(gameSlug) && gameSlug !== JUST_LIFT_GAME_SLUG) return null;
  if (typeof row.comparableKey !== "string" || !row.comparableKey.trim()) return null;
  const optionId = typeof row.optionId === "string" && row.optionId.trim() ? row.optionId.trim() : null;
  const challengeId = typeof row.challengeId === "string" ? row.challengeId : null;
  const targetBpm =
    typeof row.targetBpm === "number" && Number.isFinite(row.targetBpm)
      ? row.targetBpm
      : null;

  if (gameSlug === JUST_LIFT_GAME_SLUG) {
    if (typeof row.path !== "string" || !isJustLiftPath(row.path)) return null;
    if (typeof row.objective !== "string" || !isJustLiftObjective(row.objective)) {
      return null;
    }
    if (typeof row.loadClass !== "string" || !isJustLiftLoadClass(row.loadClass)) {
      return null;
    }
    if (typeof row.exerciseType !== "string" || !row.exerciseType.trim()) return null;
    return {
      gameSlug: JUST_LIFT_GAME_SLUG,
      path: row.path,
      objective: row.objective,
      loadClass: row.loadClass,
      exerciseType: row.exerciseType.trim(),
      optionId,
      targetBpm,
      challengeId,
      comparableKey: row.comparableKey.trim(),
    };
  }

  if (gameSlug === REACT_GAME_SLUG) {
    return {
      gameSlug: REACT_GAME_SLUG,
      path: "react",
      objective: "reaction",
      loadClass: "bodyweight",
      exerciseType: "reaction",
      optionId: null,
      targetBpm: null,
      challengeId: null,
      comparableKey: row.comparableKey.trim(),
    };
  }

  if (typeof row.exerciseType !== "string" || !row.exerciseType.trim()) return null;
  return {
    gameSlug,
    path: typeof row.path === "string" && row.path.trim() ? row.path.trim() : "pack",
    objective:
      typeof row.objective === "string" && row.objective.trim()
        ? row.objective.trim()
        : gameSlug === "beat-drop"
          ? "rhythm"
          : "technique",
    loadClass:
      typeof row.loadClass === "string" && row.loadClass.trim()
        ? row.loadClass.trim()
        : "bodyweight",
    exerciseType: row.exerciseType.trim(),
    optionId,
    targetBpm,
    challengeId,
    comparableKey: row.comparableKey.trim(),
  };
}

export function cloneArenaRulesForRematch(
  rules: ArenaDuelRulesSnapshot
): ArenaDuelRulesSnapshot {
  return { ...rules };
}

export function arenaRedeemAllowsPlay(status: ArenaRedeemStatus): boolean {
  return status === "ok" || status === "already_redeemed";
}

export function arenaRedeemIsReplayAttack(status: ArenaRedeemStatus): boolean {
  return status === "replay";
}
