import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";
import { isArenaPackSlug, isArenaPartyGame } from "@/lib/arena/game-definition";
import { getArenaGameDefinition } from "@/lib/arena/game-pack";
import {
  isJustLiftLoadClass,
  isJustLiftObjective,
  JUST_LIFT_GAME_SLUG,
  parseJustLiftArenaMeta,
  pickJustLiftObjectiveScore,
  type JustLiftLoadClass,
  type JustLiftObjective,
} from "@/lib/arena/just-lift";
import { resolveArenaMeasurementClass } from "@/lib/arena/measurement-class";
import {
  collapseComparableParts,
  parseArenaPackMeta,
  pickArenaPackScore,
} from "@/lib/arena/pack-attempt";
import { moveComparableParts } from "@/lib/arena/move-on-cue";
import type {
  ArenaMatchStatus,
  ArenaMatchType,
  ArenaMeasurementClass,
} from "@/lib/arena/types";

export type ArenaCanonicalAttempt = {
  id: string;
  athleteId: string;
  challengeSlug: string;
  exerciseType: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore: number | null;
  velocityAvgMps: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  repAnalysisId: string | null;
  rawOutput: Record<string, unknown> | null;
};

export type ArenaMatchContext = {
  id?: string;
  gameSlug: string;
  matchType: ArenaMatchType;
  status: ArenaMatchStatus;
  scoringVersion: string;
  rulesVersion: string;
  rulesSnapshot: Record<string, unknown> | null;
};

export type ArenaGameAdapter = {
  slug: string;
  supportedMatchTypes: readonly ArenaMatchType[];
  supportsParty: boolean;
  higherIsBetter: true;
  isCompatibleAttempt(
    attempt: ArenaCanonicalAttempt,
    match: ArenaMatchContext
  ): boolean;
  competitionScore(
    attempt: ArenaCanonicalAttempt,
    match: ArenaMatchContext
  ): number | null;
  measurementClass(
    attempt: ArenaCanonicalAttempt,
    match: ArenaMatchContext
  ): ArenaMeasurementClass;
  comparableKeyParts(
    attempt: ArenaCanonicalAttempt,
    match: ArenaMatchContext
  ): Record<string, string | number | null | undefined>;
};

function snapshotString(
  snapshot: Record<string, unknown> | null,
  key: string
): string | null {
  if (!snapshot) return null;
  const value = snapshot[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function snapshotNumber(
  snapshot: Record<string, unknown> | null,
  key: string
): number | null {
  if (!snapshot) return null;
  const value = snapshot[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function justLiftObjectiveFrom(
  attempt: ArenaCanonicalAttempt,
  match: ArenaMatchContext
): JustLiftObjective {
  const fromRules = snapshotString(match.rulesSnapshot, "objective");
  if (fromRules && isJustLiftObjective(fromRules)) return fromRules;
  const meta = parseJustLiftArenaMeta(attempt.rawOutput);
  if (meta) return meta.objective;
  return "technique";
}

function justLiftLoadFrom(
  attempt: ArenaCanonicalAttempt,
  match: ArenaMatchContext
): JustLiftLoadClass {
  const fromRules = snapshotString(match.rulesSnapshot, "loadClass");
  if (fromRules && isJustLiftLoadClass(fromRules)) return fromRules;
  const meta = parseJustLiftArenaMeta(attempt.rawOutput);
  if (meta) return meta.loadClass;
  return "bodyweight";
}

const justLiftAdapter: ArenaGameAdapter = {
  slug: JUST_LIFT_GAME_SLUG,
  supportedMatchTypes: ["solo", "async_duel", "live_duel", "group", "event"],
  supportsParty: true,
  higherIsBetter: true,
  isCompatibleAttempt(attempt, match) {
    if (match.gameSlug !== JUST_LIFT_GAME_SLUG) return false;
    const slug = attempt.challengeSlug;
    if (slug.startsWith("just-lift") || slug === "metronome-free") return true;
    const meta = parseJustLiftArenaMeta(attempt.rawOutput);
    return meta?.gameSlug === JUST_LIFT_GAME_SLUG;
  },
  competitionScore(attempt, match) {
    return pickJustLiftObjectiveScore({
      objective: justLiftObjectiveFrom(attempt, match),
      rhythmScore: attempt.rhythmScore,
      tempoAccuracy: attempt.tempoAccuracy,
      formScore: attempt.movementScore,
      movementScore: attempt.movementScore,
      consistencyScore: null,
      velocityScore: attempt.movementScore,
      velocityAvgMps: attempt.velocityAvgMps,
      source: attempt.source,
    });
  },
  measurementClass(attempt) {
    return resolveArenaMeasurementClass({ source: attempt.source });
  },
  comparableKeyParts(attempt, match) {
    const objective = justLiftObjectiveFrom(attempt, match);
    const loadClass = justLiftLoadFrom(attempt, match);
    const exerciseType =
      snapshotString(match.rulesSnapshot, "exerciseType") ?? attempt.exerciseType;
    const targetBpm =
      snapshotNumber(match.rulesSnapshot, "targetBpm") ??
      parseJustLiftArenaMeta(attempt.rawOutput)?.targetBpm ??
      attempt.targetBpm;
    return {
      movement: exerciseType,
      objective,
      load: loadClass,
      ...(objective === "rhythm" && targetBpm > 0 ? { bpm: targetBpm } : {}),
    };
  },
};

function packAdapter(slug: string): ArenaGameAdapter {
  const definition = getArenaGameDefinition(slug);
  return {
    slug,
    supportedMatchTypes: definition?.supportedMatchTypes ?? ["solo", "async_duel"],
    supportsParty: isArenaPartyGame(slug),
    higherIsBetter: true,
    isCompatibleAttempt(attempt, match) {
      if (match.gameSlug !== slug) return false;
      if (attempt.challengeSlug === slug || attempt.challengeSlug.startsWith(`${slug}-`)) {
        return true;
      }
      const meta = parseArenaPackMeta(attempt.rawOutput);
      return meta?.gameSlug === slug;
    },
    competitionScore(attempt) {
      if (!isArenaPackSlug(slug)) return attempt.movementScore;
      return pickArenaPackScore({
        gameSlug: slug,
        rhythmScore: attempt.rhythmScore,
        movementScore: attempt.movementScore,
        rankingScore: attempt.movementScore,
      });
    },
    measurementClass(attempt) {
      if (slug === "react") {
        return resolveArenaMeasurementClass({
          source: attempt.source === "unavailable" || attempt.source === "demo"
            ? attempt.source
            : "local_device",
        });
      }
      return resolveArenaMeasurementClass({ source: attempt.source });
    },
    comparableKeyParts(attempt, match) {
      const meta = parseArenaPackMeta(attempt.rawOutput);
      const movement =
        snapshotString(match.rulesSnapshot, "exerciseType") ??
        meta?.exerciseType ??
        attempt.exerciseType;
      if (slug === "react") return { rounds: 5 };
      if (slug === "collapse-runner") return collapseComparableParts();
      if (slug === "move-on-cue") return moveComparableParts();
      if (slug === "beat-drop") {
        const bpm = snapshotNumber(match.rulesSnapshot, "targetBpm") ?? meta?.targetBpm;
        return {
          movement,
          objective: "rhythm",
          ...(bpm != null && bpm > 0 ? { bpm } : {}),
        };
      }
      if (slug === "flight" || slug === "launch") {
        return {
          movement: meta?.movementId ?? movement,
          component: meta?.optionId ?? snapshotString(match.rulesSnapshot, "optionId"),
        };
      }
      return { movement };
    },
  };
}

const ADAPTERS: Record<string, ArenaGameAdapter> = {
  [JUST_LIFT_GAME_SLUG]: justLiftAdapter,
  "perfect-rep": packAdapter("perfect-rep"),
  flight: packAdapter("flight"),
  launch: packAdapter("launch"),
  react: packAdapter("react"),
  "beat-drop": packAdapter("beat-drop"),
};

export function getArenaGameAdapter(gameSlug: string): ArenaGameAdapter | null {
  if (ADAPTERS[gameSlug]) return ADAPTERS[gameSlug];
  if (isArenaPackSlug(gameSlug)) return packAdapter(gameSlug);
  return null;
}

export function arenaAdapterHigherIsBetter(gameSlug: string): boolean {
  return getArenaGameAdapter(gameSlug)?.higherIsBetter ?? true;
}

export type ResolvedCompetitiveResult = {
  ok: true;
  score: number | null;
  measurementClass: ArenaMeasurementClass;
  comparableKeyParts: Record<string, string | number | null | undefined>;
};

export function resolveCompetitiveResult(
  attempt: ArenaCanonicalAttempt,
  match: ArenaMatchContext
): ResolvedCompetitiveResult | { ok: false; reason: "adapter_missing" | "incompatible_game" } {
  const adapter = getArenaGameAdapter(match.gameSlug);
  if (!adapter) return { ok: false, reason: "adapter_missing" };
  if (!adapter.isCompatibleAttempt(attempt, match)) {
    return { ok: false, reason: "incompatible_game" };
  }
  const measurementClass = adapter.measurementClass(attempt, match);
  const score =
    measurementClass === "unavailable"
      ? null
      : adapter.competitionScore(attempt, match);
  return {
    ok: true,
    score,
    measurementClass,
    comparableKeyParts: adapter.comparableKeyParts(attempt, match),
  };
}
