import type { Route } from "next";
import {
  ARENA_GENERIC_DISPLAY_LABEL,
  arenaDisplayAvatarUrl,
  arenaDisplayLabel,
  type ArenaDisplayIdentityInput,
} from "@/lib/arena/display-identity";
import {
  isJustLiftObjective,
  parseJustLiftArenaMeta,
  pickJustLiftObjectiveScore,
  metricsFromJustLiftAttempt,
  measurementClassForJustLiftSource,
} from "@/lib/arena/just-lift";
import { isLeaderboardEligible } from "@/lib/arena/measurement-class";
import {
  arenaPackResultHref,
  parseArenaPackMeta,
  pickArenaPackScore,
} from "@/lib/arena/pack-attempt";
import { describeArenaComparableKey, formatArenaRankingScore } from "@/lib/arena/rankings";
import { parseArenaComparableKey } from "@/lib/arena/result-validity";
import type { ArenaMeasurementClass } from "@/lib/arena/types";
import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";

export const ARENA_RECORD_SCOPES = ["personal", "room", "event", "venue"] as const;
export type ArenaRecordScope = (typeof ARENA_RECORD_SCOPES)[number];

export const ARENA_RECORD_HEADLINES = {
  personal: "NEW PERSONAL BEST",
  room: "NEW ROOM RECORD",
  event: "NEW EVENT RECORD",
} as const;

export const ARENA_RECORD_BURST_MS = 1_800;
export const ARENA_RECORD_BURST_REDUCED_MS = 900;

export const ARENA_VENUE_RECORD_LATER =
  "Venue records are later. Athlete Houze venues are not assumed.";
export const ARENA_EVENT_RECORD_LATER =
  "Event records appear when you compete in a hosted local event.";

export type ArenaRecordAttempt = {
  id: string;
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  rhythmScore: number | null;
  movementScore: number | null;
  source: ChallengeAttemptSource;
  targetBpm?: number;
  rawOutput?: Record<string, unknown> | null;
};

export type ArenaRecordRow = {
  scope: ArenaRecordScope;
  gameSlug: string;
  gameLabel: string;
  score: number;
  scoreLabel: string;
  measurementLabel: string;
  comparableKey: string;
  holderLabel?: string;
  href?: Route;
  available: boolean;
  laterLabel?: string;
};

export type ArenaDisplayCard = {
  label: string;
  avatarUrl: string | null;
  gamesPlayed: number;
  keyRecords: ArenaRecordRow[];
  rankLater: true;
};

export function arenaRecordHeadline(scope: Exclude<ArenaRecordScope, "venue">): string {
  return ARENA_RECORD_HEADLINES[scope];
}

export function didBreakArenaRecord(input: {
  previousBest: number | null;
  nextScore: number;
  eligible: boolean;
}): boolean {
  if (!input.eligible) return false;
  if (!Number.isFinite(input.nextScore)) return false;
  if (input.previousBest == null) return true;
  return input.nextScore > input.previousBest;
}

export function classifyArenaRecordBreak(input: {
  previousBest: number | null;
  nextScore: number;
  eligible: boolean;
  scope: Exclude<ArenaRecordScope, "venue">;
}): Exclude<ArenaRecordScope, "venue"> | null {
  return didBreakArenaRecord(input) ? input.scope : null;
}

export function venueRecordPlaceholder(): ArenaRecordRow {
  return {
    scope: "venue",
    gameSlug: "arena",
    gameLabel: "Venue",
    score: 0,
    scoreLabel: "—",
    measurementLabel: "Later",
    comparableKey: "",
    available: false,
    laterLabel: ARENA_VENUE_RECORD_LATER,
  };
}

export function eventRecordPlaceholder(): ArenaRecordRow {
  return {
    scope: "event",
    gameSlug: "arena",
    gameLabel: "Event",
    score: 0,
    scoreLabel: "—",
    measurementLabel: "Later",
    comparableKey: "",
    available: false,
    laterLabel: ARENA_EVENT_RECORD_LATER,
  };
}

function scoreFromAttempt(attempt: ArenaRecordAttempt): {
  comparableKey: string;
  gameSlug: string;
  score: number;
  measurementClass: ArenaMeasurementClass;
  href: Route;
} | null {
  if (attempt.source === "demo" || attempt.source === "unavailable") return null;
  const pack = parseArenaPackMeta(attempt.rawOutput ?? null);
  if (pack) {
    const parsed = parseArenaComparableKey(pack.comparableKey);
    const measurementClass =
      parsed?.measurementClass ??
      measurementClassForJustLiftSource(attempt.source);
    if (!isLeaderboardEligible({ score: 1, measurementClass })) return null;
    const score = pickArenaPackScore({
      gameSlug: pack.gameSlug,
      rhythmScore: attempt.rhythmScore,
      movementScore: attempt.movementScore,
    });
    if (score == null || !isLeaderboardEligible({ score, measurementClass })) return null;
    return {
      comparableKey: pack.comparableKey,
      gameSlug: pack.gameSlug,
      score,
      measurementClass,
      href: arenaPackResultHref(pack.gameSlug, attempt.id),
    };
  }

  const justLift = parseJustLiftArenaMeta(attempt.rawOutput);
  if (!justLift) return null;
  const measurementClass = measurementClassForJustLiftSource(attempt.source);
  if (!isLeaderboardEligible({ score: 1, measurementClass })) return null;
  const stored = metricsFromJustLiftAttempt({
    ...attempt,
    targetBpm: attempt.targetBpm ?? 0,
  });
  const score = pickJustLiftObjectiveScore({
    objective: isJustLiftObjective(justLift.objective) ? justLift.objective : "rhythm",
    ...stored,
    source: attempt.source,
  });
  if (score == null || !isLeaderboardEligible({ score, measurementClass })) return null;
  return {
    comparableKey: justLift.comparableKey,
    gameSlug: justLift.gameSlug,
    score,
    measurementClass,
    href: `/app/arena/games/just-lift/result/${attempt.id}` as Route,
  };
}

export function listArenaPersonalBests(attempts: readonly ArenaRecordAttempt[]): ArenaRecordRow[] {
  const best = new Map<string, ArenaRecordRow>();
  for (const attempt of attempts) {
    const scored = scoreFromAttempt(attempt);
    if (!scored) continue;
    const described = describeArenaComparableKey(scored.comparableKey);
    const row: ArenaRecordRow = {
      scope: "personal",
      gameSlug: scored.gameSlug,
      gameLabel: described.gameLabel,
      score: scored.score,
      scoreLabel: formatArenaRankingScore(scored.gameSlug, scored.score),
      measurementLabel: described.rulesLabel,
      comparableKey: scored.comparableKey,
      href: scored.href,
      available: true,
    };
    const current = best.get(scored.comparableKey);
    if (!current || scored.score > current.score) {
      best.set(scored.comparableKey, row);
    }
  }
  return [...best.values()].sort((a, b) => a.gameLabel.localeCompare(b.gameLabel));
}

export function listArenaRoomRecords(
  rows: readonly {
    comparableKey: string;
    score: number | null;
    measurementClass: ArenaMeasurementClass;
    holderLabel: string;
    roomId: string;
    leaderboardEligible?: boolean;
  }[]
): ArenaRecordRow[] {
  const best = new Map<string, ArenaRecordRow>();
  for (const row of rows) {
    const eligible =
      row.leaderboardEligible ??
      isLeaderboardEligible({ score: row.score, measurementClass: row.measurementClass });
    if (!eligible || row.score == null) continue;
    if (row.measurementClass === "manual" || row.measurementClass === "unavailable") continue;
    const described = describeArenaComparableKey(row.comparableKey);
    const next: ArenaRecordRow = {
      scope: "room",
      gameSlug: described.gameSlug,
      gameLabel: described.gameLabel,
      score: row.score,
      scoreLabel: formatArenaRankingScore(described.gameSlug, row.score),
      measurementLabel: described.rulesLabel,
      comparableKey: row.comparableKey,
      holderLabel: row.holderLabel.trim() || ARENA_GENERIC_DISPLAY_LABEL,
      href: `/app/arena/room/${row.roomId}` as Route,
      available: true,
    };
    const key = `${row.roomId}|${row.comparableKey}`;
    const current = best.get(key);
    if (!current || row.score > current.score) best.set(key, next);
  }
  return [...best.values()].sort((a, b) => a.gameLabel.localeCompare(b.gameLabel));
}

export function listArenaEventRecords(
  rows: readonly {
    comparableKey: string;
    score: number | null;
    measurementClass: ArenaMeasurementClass;
    holderLabel: string;
    eventId: string;
    leaderboardEligible?: boolean;
  }[]
): ArenaRecordRow[] {
  const best = new Map<string, ArenaRecordRow>();
  for (const row of rows) {
    const eligible =
      row.leaderboardEligible ??
      isLeaderboardEligible({ score: row.score, measurementClass: row.measurementClass });
    if (!eligible || row.score == null) continue;
    if (row.measurementClass === "manual" || row.measurementClass === "unavailable") continue;
    const described = describeArenaComparableKey(row.comparableKey);
    const next: ArenaRecordRow = {
      scope: "event",
      gameSlug: described.gameSlug,
      gameLabel: described.gameLabel,
      score: row.score,
      scoreLabel: formatArenaRankingScore(described.gameSlug, row.score),
      measurementLabel: described.rulesLabel,
      comparableKey: row.comparableKey,
      holderLabel: row.holderLabel.trim() || ARENA_GENERIC_DISPLAY_LABEL,
      available: true,
    };
    const key = `${row.eventId}|${row.comparableKey}`;
    const current = best.get(key);
    if (!current || row.score > current.score) best.set(key, next);
  }
  return [...best.values()].sort((a, b) => a.gameLabel.localeCompare(b.gameLabel));
}

export function pickArenaKeyRecords(
  records: readonly ArenaRecordRow[],
  limit = 3
): ArenaRecordRow[] {
  const personal = records.filter((row) => row.scope === "personal" && row.available);
  const byGame = new Map<string, ArenaRecordRow>();
  for (const row of personal) {
    const current = byGame.get(row.gameSlug);
    if (!current || row.score > current.score) byGame.set(row.gameSlug, row);
  }
  return [...byGame.values()]
    .sort((a, b) => a.gameLabel.localeCompare(b.gameLabel))
    .slice(0, limit);
}

export function countArenaGamesPlayed(input: {
  attempts: readonly ArenaRecordAttempt[];
  matchGameSlugs: readonly string[];
}): number {
  const slugs = new Set<string>();
  for (const attempt of input.attempts) {
    const scored = scoreFromAttempt(attempt);
    if (scored) slugs.add(scored.gameSlug);
  }
  for (const slug of input.matchGameSlugs) {
    if (slug.trim()) slugs.add(slug.trim());
  }
  return slugs.size;
}

export function buildArenaDisplayCard(input: {
  identity: ArenaDisplayIdentityInput;
  avatarUrl?: string | null;
  records: readonly ArenaRecordRow[];
  gamesPlayed: number;
}): ArenaDisplayCard {
  const label = arenaDisplayLabel(input.identity);
  return {
    label,
    avatarUrl: arenaDisplayAvatarUrl({ label, avatarUrl: input.avatarUrl }),
    gamesPlayed: input.gamesPlayed,
    keyRecords: pickArenaKeyRecords(input.records),
    rankLater: true,
  };
}

export function roomRecordNotificationFromResults(input: {
  results: readonly {
    athleteId: string;
    score: number | null;
    completedAt: string | null;
    comparableKey: string;
    measurementClass: ArenaMeasurementClass;
    leaderboardEligible?: boolean;
  }[];
  labels: ReadonlyMap<string, string>;
}): { label: string; score: number; headline: string } | null {
  const ordered = [...input.results].sort((a, b) =>
    (a.completedAt ?? "").localeCompare(b.completedAt ?? "")
  );
  const latest = ordered.at(-1);
  if (!latest || latest.score == null || !latest.completedAt) return null;
  const eligible =
    latest.leaderboardEligible ??
    isLeaderboardEligible({
      score: latest.score,
      measurementClass: latest.measurementClass,
    });
  if (!eligible) return null;
  const previous = ordered
    .slice(0, -1)
    .filter(
      (row) =>
        row.comparableKey === latest.comparableKey &&
        row.measurementClass === latest.measurementClass &&
        (row.leaderboardEligible ??
          isLeaderboardEligible({
            score: row.score,
            measurementClass: row.measurementClass,
          }))
    )
    .map((row) => row.score)
    .filter((score): score is number => score != null);
  const previousBest = previous.length > 0 ? Math.max(...previous) : null;
  if (!didBreakArenaRecord({ previousBest, nextScore: latest.score, eligible: true })) {
    return null;
  }
  return {
    label: input.labels.get(latest.athleteId) ?? ARENA_GENERIC_DISPLAY_LABEL,
    score: latest.score,
    headline: ARENA_RECORD_HEADLINES.room,
  };
}
