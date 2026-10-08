import { buildArenaQrMatrix } from "@/lib/arena/qr";
import type { ArenaMatchType } from "@/lib/arena/types";

export const ARENA_CREW_MAX_MEMBERS = 8;
export const ARENA_CREW_MIN_MEMBERS = 1;
export const ARENA_CREW_MIN_SCORERS = 2;
export const ARENA_CREW_COUNTED_MEMBERS = 4;
export const ARENA_CREW_CONTRIBUTION_CAP = 0.4;
export const ARENA_CREW_PATH_PREFIX = "/crew";
export const ARENA_CREW_POLL_MS = 4_000;

export const ARENA_CREW_STATUSES = ["active", "disbanded"] as const;
export type ArenaCrewStatus = (typeof ARENA_CREW_STATUSES)[number];

export const ARENA_CREW_MEMBER_STATUSES = ["joined", "left"] as const;
export type ArenaCrewMemberStatus = (typeof ARENA_CREW_MEMBER_STATUSES)[number];

export const ARENA_CREW_JOIN_STATUSES = [
  "ok",
  "already_joined",
  "unauthenticated",
  "invalid",
  "closed",
  "full",
  "in_other_crew",
  "rate_limited",
] as const;
export type ArenaCrewJoinStatus = (typeof ARENA_CREW_JOIN_STATUSES)[number];

export type ArenaCrewShareCard = {
  shareUrl: string;
  shortCode: string;
  shareText: string;
  qr: { size: number; modules: boolean[][] };
};

/** memberKey is an opaque display key (seed slot or season hash), never an athlete id. */
export type ArenaCrewContribution = {
  memberKey: string;
  label: string;
  points: number;
  counted: number;
  capped: boolean;
};

export function isArenaCrewStatus(value: string): value is ArenaCrewStatus {
  return (ARENA_CREW_STATUSES as readonly string[]).includes(value);
}

export function isArenaCrewJoinStatus(value: string): value is ArenaCrewJoinStatus {
  return (ARENA_CREW_JOIN_STATUSES as readonly string[]).includes(value);
}

export function arenaCrewPath(code: string): string {
  return `${ARENA_CREW_PATH_PREFIX}/${encodeURIComponent(code.trim().toUpperCase())}`;
}

export function arenaCrewJoinAllowsEnter(status: ArenaCrewJoinStatus): boolean {
  return status === "ok" || status === "already_joined";
}

export function canJoinArenaCrew(input: {
  status: ArenaCrewStatus;
  memberCount: number;
}): boolean {
  return input.status === "active" && input.memberCount < ARENA_CREW_MAX_MEMBERS;
}

export function arenaCrewShareCard(shortCode: string, shareUrl: string): ArenaCrewShareCard {
  return {
    shareUrl,
    shortCode,
    shareText: `VANTA ARENA\nCrew code ${shortCode}\n${shareUrl}\nMax ${ARENA_CREW_MAX_MEMBERS}. No gambling.`,
    qr: buildArenaQrMatrix(shareUrl),
  };
}

export function crewEligibleMatchTypes(): readonly ArenaMatchType[] {
  return ["async_duel", "live_duel", "group", "event"];
}

/**
 * Crew score uses actual competition points, then two fairness rules:
 * 1. At least two members must have scored. One athlete cannot rank a crew.
 * 2. Count the best four members, then cap any one of them at 40% of that sum.
 */
export function aggregateArenaCrewScore(
  members: readonly { memberKey: string; label: string; points: number }[]
): {
  ranked: boolean;
  score: number;
  scorers: number;
  contributions: ArenaCrewContribution[];
} {
  const joined = members.map((row) => ({
    memberKey: row.memberKey,
    label: row.label,
    points: Number.isFinite(row.points) ? Math.max(0, row.points) : 0,
  }));
  const scoring = joined.filter((row) => row.points > 0);
  if (scoring.length < ARENA_CREW_MIN_SCORERS) {
    return {
      ranked: false,
      score: 0,
      scorers: scoring.length,
      contributions: joined.map((row) => ({
        memberKey: row.memberKey,
        label: row.label,
        points: row.points,
        counted: 0,
        capped: false,
      })),
    };
  }

  const rankedMembers = [...joined].sort(
    (left, right) => right.points - left.points || left.label.localeCompare(right.label)
  );
  const counted = rankedMembers.slice(0, ARENA_CREW_COUNTED_MEMBERS);
  const countedIds = new Set(counted.map((row) => row.memberKey));
  const uncapped = counted.reduce((sum, row) => sum + row.points, 0);
  const cap = uncapped * ARENA_CREW_CONTRIBUTION_CAP;

  const contributions: ArenaCrewContribution[] = rankedMembers.map((row) => {
    if (!countedIds.has(row.memberKey) || row.points <= 0) {
      return {
        memberKey: row.memberKey,
        label: row.label,
        points: row.points,
        counted: 0,
        capped: false,
      };
    }
    const countedPoints = Math.min(row.points, cap);
    return {
      memberKey: row.memberKey,
      label: row.label,
      points: row.points,
      counted: countedPoints,
      capped: countedPoints < row.points,
    };
  });

  return {
    ranked: true,
    score: contributions.reduce((sum, row) => sum + row.counted, 0),
    scorers: scoring.length,
    contributions,
  };
}

export function arenaCrewFairnessCopy(): { label: string; detail: string } {
  return {
    label: "Fair contribution",
    detail:
      "A crew ranks with two scorers. Best four count. No member may supply more than 40% of that sum.",
  };
}
