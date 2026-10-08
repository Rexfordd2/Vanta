import { isLeaderboardEligible } from "@/lib/arena/measurement-class";
import { aggregateArenaCrewScore, crewEligibleMatchTypes } from "@/lib/arena/crew-ui";
import type { ArenaMatchType, ArenaMeasurementClass } from "@/lib/arena/types";

export const ARENA_SEASON_STATUSES = ["upcoming", "active", "complete"] as const;
export type ArenaSeasonStatus = (typeof ARENA_SEASON_STATUSES)[number];

export const ARENA_SEASON_WIN_POINTS = 3;
export const ARENA_SEASON_FINISH_POINTS = 1;
export const ARENA_SEASON_MIN_IMPROVEMENT_SAMPLES = 4;
export const ARENA_STREAK_WEEKS = 3;
export const ARENA_SEASON_DEFAULT_DAYS = 84;

export const ARENA_ACHIEVEMENT_TYPES = [
  "first_win",
  "five_wins",
  "new_pr",
  "three_week_streak",
  "event_champion",
  "crew_champion",
  "most_improved",
] as const;
export type ArenaAchievementType = (typeof ARENA_ACHIEVEMENT_TYPES)[number];

export const ARENA_ACHIEVEMENT_COPY: Record<
  ArenaAchievementType,
  { title: string; detail: string }
> = {
  first_win: { title: "First Win", detail: "Win a real Arena competition." },
  five_wins: { title: "Five Wins", detail: "Win five Arena competitions." },
  new_pr: { title: "New PR", detail: "Set a personal best on a comparable Arena score." },
  three_week_streak: {
    title: "Three-Week Streak",
    detail: "Post an eligible competition score in three consecutive weeks.",
  },
  event_champion: { title: "Event Champion", detail: "Win a hosted Arena event." },
  crew_champion: { title: "Crew Champion", detail: "Your crew finishes a season first." },
  most_improved: {
    title: "Most Improved",
    detail: "Largest gain from first scores to latest scores this season.",
  },
};

/** Keys are opaque per-season hashes from the database, never athlete or match ids. */
export type ArenaSeasonCompetitionRow = {
  competitorKey: string;
  isYou: boolean;
  label: string;
  crewId: string | null;
  crewName: string | null;
  matchKey: string;
  matchType: ArenaMatchType;
  gameSlug: string;
  eventKey: string | null;
  score: number | null;
  comparableKey: string;
  measurementClass: ArenaMeasurementClass;
  completedAt: string;
  leaderboardEligible: boolean;
  disqualified?: boolean;
};

export type ArenaSeasonAthleteStanding = {
  competitorKey: string;
  label: string;
  crewName: string | null;
  points: number;
  wins: number;
  finishes: number;
  rank: number | null;
  isYou?: boolean;
};

export type ArenaSeasonCrewStanding = {
  crewId: string;
  name: string;
  score: number;
  scorers: number;
  rank: number | null;
  isYours?: boolean;
};

export type ArenaSeasonAchievement = {
  type: ArenaAchievementType;
  title: string;
  detail: string;
  earned: boolean;
};

export function isArenaSeasonStatus(value: string): value is ArenaSeasonStatus {
  return (ARENA_SEASON_STATUSES as readonly string[]).includes(value);
}

export function isArenaAchievementType(value: string): value is ArenaAchievementType {
  return (ARENA_ACHIEVEMENT_TYPES as readonly string[]).includes(value);
}

export function seasonIsLive(input: {
  status: ArenaSeasonStatus;
  startsAt: string;
  endsAt: string;
  now?: number;
}): boolean {
  if (input.status === "complete") return false;
  const now = input.now ?? Date.now();
  const start = Date.parse(input.startsAt);
  const end = Date.parse(input.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  return now >= start && now <= end && (input.status === "active" || input.status === "upcoming");
}

export function isSeasonEligibleResult(
  row: ArenaSeasonCompetitionRow,
  season: { startsAt: string; endsAt: string; eligibleGames: readonly string[] }
): boolean {
  if (row.disqualified) return false;
  if (!crewEligibleMatchTypes().includes(row.matchType)) return false;
  if (row.matchType === "solo") return false;
  if (!season.eligibleGames.includes(row.gameSlug)) return false;
  const at = Date.parse(row.completedAt);
  if (!Number.isFinite(at)) return false;
  if (at < Date.parse(season.startsAt) || at > Date.parse(season.endsAt)) return false;
  return isLeaderboardEligible({
    score: row.score,
    measurementClass: row.measurementClass,
  });
}

export function isoWeekKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function hasConsecutiveWeekStreak(
  completedAt: readonly string[],
  weeks = ARENA_STREAK_WEEKS
): boolean {
  const keys = [
    ...new Set(completedAt.map(isoWeekKey).filter((key) => key.length > 0)),
  ].sort();
  if (keys.length < weeks) return false;
  const ordinal = (key: string) => {
    const [year, week] = key.split("-W");
    return Number(year) * 53 + Number(week);
  };
  let run = 1;
  for (let index = 1; index < keys.length; index += 1) {
    const gap = ordinal(keys[index]!) - ordinal(keys[index - 1]!);
    run = gap === 1 ? run + 1 : 1;
    if (run >= weeks) return true;
  }
  return false;
}

export function pointsForCompetitionMatch(input: {
  eligibleCount: number;
  rank: number | null;
}): { points: number; win: boolean; finish: boolean } {
  if (input.eligibleCount < 2 || input.rank == null) {
    return { points: 0, win: false, finish: false };
  }
  if (input.rank === 1) {
    return { points: ARENA_SEASON_WIN_POINTS, win: true, finish: true };
  }
  return { points: ARENA_SEASON_FINISH_POINTS, win: false, finish: true };
}

function rankMatch(rows: readonly ArenaSeasonCompetitionRow[]): Map<string, number> {
  const eligible = rows
    .filter((row) => row.score != null && !row.disqualified)
    .slice()
    .sort((left, right) => {
      const scoreDelta = (right.score ?? 0) - (left.score ?? 0);
      if (scoreDelta !== 0) return scoreDelta;
      return Date.parse(left.completedAt) - Date.parse(right.completedAt);
    });
  const ranks = new Map<string, number>();
  eligible.forEach((row, index) => {
    ranks.set(row.competitorKey, index + 1);
  });
  return ranks;
}

export function scoreArenaSeasonAthletes(
  rows: readonly ArenaSeasonCompetitionRow[],
  season: { startsAt: string; endsAt: string; eligibleGames: readonly string[] }
): Map<string, { points: number; wins: number; finishes: number; label: string; crewName: string | null }> {
  const eligible = rows.filter((row) => isSeasonEligibleResult(row, season));
  const byMatch = new Map<string, ArenaSeasonCompetitionRow[]>();
  for (const row of eligible) {
    const list = byMatch.get(row.matchKey) ?? [];
    list.push(row);
    byMatch.set(row.matchKey, list);
  }

  const tallies = new Map<
    string,
    { points: number; wins: number; finishes: number; label: string; crewName: string | null }
  >();
  const bump = (row: ArenaSeasonCompetitionRow, add: { points: number; win: boolean; finish: boolean }) => {
    const current = tallies.get(row.competitorKey) ?? {
      points: 0,
      wins: 0,
      finishes: 0,
      label: row.label,
      crewName: row.crewName,
    };
    current.points += add.points;
    if (add.win) current.wins += 1;
    if (add.finish) current.finishes += 1;
    current.label = row.label;
    current.crewName = row.crewName;
    tallies.set(row.competitorKey, current);
  };

  for (const matchRows of byMatch.values()) {
    const ranks = rankMatch(matchRows);
    for (const row of matchRows) {
      bump(
        row,
        pointsForCompetitionMatch({
          eligibleCount: ranks.size,
          rank: ranks.get(row.competitorKey) ?? null,
        })
      );
    }
  }
  return tallies;
}

export function rankArenaSeasonIndividuals(
  tallies: Map<string, { points: number; wins: number; finishes: number; label: string; crewName: string | null }>,
  youId?: string
): ArenaSeasonAthleteStanding[] {
  const rows = [...tallies.entries()]
    .map(([competitorKey, tally]) => ({
      competitorKey,
      label: tally.label,
      crewName: tally.crewName,
      points: tally.points,
      wins: tally.wins,
      finishes: tally.finishes,
      rank: null as number | null,
      isYou: competitorKey === youId,
    }))
    .filter((row) => row.points > 0)
    .sort(
      (left, right) =>
        right.points - left.points ||
        right.wins - left.wins ||
        right.finishes - left.finishes ||
        left.label.localeCompare(right.label)
    );
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });
  return rows;
}

export function rankArenaSeasonCrews(input: {
  members: readonly { crewId: string; crewName: string; competitorKey: string; label: string; points: number }[];
  yourCrewId?: string | null;
}): ArenaSeasonCrewStanding[] {
  const byCrew = new Map<string, { name: string; members: { memberKey: string; label: string; points: number }[] }>();
  for (const row of input.members) {
    const crew = byCrew.get(row.crewId) ?? { name: row.crewName, members: [] };
    crew.members.push({ memberKey: row.competitorKey, label: row.label, points: row.points });
    byCrew.set(row.crewId, crew);
  }
  const standings: ArenaSeasonCrewStanding[] = [];
  for (const [crewId, crew] of byCrew) {
    const aggregated = aggregateArenaCrewScore(crew.members);
    if (!aggregated.ranked) continue;
    standings.push({
      crewId,
      name: crew.name,
      score: aggregated.score,
      scorers: aggregated.scorers,
      rank: null,
      isYours: crewId === input.yourCrewId,
    });
  }
  standings.sort(
    (left, right) => right.score - left.score || right.scorers - left.scorers || left.name.localeCompare(right.name)
  );
  standings.forEach((row, index) => {
    row.rank = index + 1;
  });
  return standings;
}

function firstSeasonPersonalBest(input: {
  competitorKey: string;
  rows: readonly ArenaSeasonCompetitionRow[];
  season: { startsAt: string; endsAt: string };
}): boolean {
  const start = Date.parse(input.season.startsAt);
  const end = Date.parse(input.season.endsAt);
  const byKey = new Map<string, ArenaSeasonCompetitionRow[]>();
  for (const row of input.rows) {
    if (row.competitorKey !== input.competitorKey) continue;
    if (!isLeaderboardEligible({ score: row.score, measurementClass: row.measurementClass })) {
      continue;
    }
    const list = byKey.get(row.comparableKey) ?? [];
    list.push(row);
    byKey.set(row.comparableKey, list);
  }
  for (const list of byKey.values()) {
    const ordered = [...list].sort(
      (left, right) => Date.parse(left.completedAt) - Date.parse(right.completedAt)
    );
    let bestBefore = -Infinity;
    for (const row of ordered) {
      const score = row.score ?? -Infinity;
      const at = Date.parse(row.completedAt);
      const inSeason = at >= start && at <= end;
      if (inSeason && score > bestBefore) return true;
      if (score > bestBefore) bestBefore = score;
    }
  }
  return false;
}

export function mostImprovedAthleteId(
  rows: readonly ArenaSeasonCompetitionRow[],
  season: { startsAt: string; endsAt: string; eligibleGames: readonly string[] }
): string | null {
  const eligible = rows
    .filter((row) => isSeasonEligibleResult(row, season) && row.score != null)
    .sort((left, right) => Date.parse(left.completedAt) - Date.parse(right.completedAt));
  const byAthleteKey = new Map<string, number[]>();
  for (const row of eligible) {
    const key = `${row.competitorKey}|${row.comparableKey}`;
    const list = byAthleteKey.get(key) ?? [];
    list.push(row.score as number);
    byAthleteKey.set(key, list);
  }
  let bestId: string | null = null;
  let bestGain = 0;
  for (const [key, scores] of byAthleteKey) {
    if (scores.length < ARENA_SEASON_MIN_IMPROVEMENT_SAMPLES) continue;
    const first = (scores[0]! + scores[1]!) / 2;
    const last = (scores[scores.length - 2]! + scores[scores.length - 1]!) / 2;
    const gain = last - first;
    if (gain > bestGain) {
      bestGain = gain;
      bestId = key.split("|")[0] ?? null;
    }
  }
  return bestGain > 0 ? bestId : null;
}

export function athleteWonEvent(
  rows: readonly ArenaSeasonCompetitionRow[],
  competitorKey: string,
  season: { startsAt: string; endsAt: string; eligibleGames: readonly string[] }
): boolean {
  const eligible = rows.filter((row) => isSeasonEligibleResult(row, season) && row.matchType === "event");
  const byMatch = new Map<string, ArenaSeasonCompetitionRow[]>();
  for (const row of eligible) {
    const list = byMatch.get(row.matchKey) ?? [];
    list.push(row);
    byMatch.set(row.matchKey, list);
  }
  for (const matchRows of byMatch.values()) {
    const ranks = rankMatch(matchRows);
    if (ranks.size >= 2 && ranks.get(competitorKey) === 1) return true;
  }
  return false;
}

export function evaluateArenaAchievements(input: {
  competitorKey: string;
  lifetimeRows: readonly ArenaSeasonCompetitionRow[];
  seasonRows: readonly ArenaSeasonCompetitionRow[];
  season: { startsAt: string; endsAt: string; eligibleGames: readonly string[]; status: ArenaSeasonStatus };
  crewRank: number | null;
}): ArenaSeasonAchievement[] {
  const athleteWins = countArenaWinsForAthlete(input.lifetimeRows, input.competitorKey);
  const seasonEligible = input.seasonRows.filter((row) =>
    isSeasonEligibleResult(row, input.season)
  );
  const athleteSeason = seasonEligible.filter((row) => row.competitorKey === input.competitorKey);
  const improvedId = mostImprovedAthleteId(input.seasonRows, input.season);
  const earned: Record<ArenaAchievementType, boolean> = {
    first_win: athleteWins >= 1,
    five_wins: athleteWins >= 5,
    new_pr: firstSeasonPersonalBest({
      competitorKey: input.competitorKey,
      rows: input.lifetimeRows,
      season: input.season,
    }),
    three_week_streak: hasConsecutiveWeekStreak(athleteSeason.map((row) => row.completedAt)),
    event_champion: athleteWonEvent(input.seasonRows, input.competitorKey, input.season),
    crew_champion: input.season.status === "complete" && input.crewRank === 1,
    most_improved: improvedId === input.competitorKey,
  };
  return ARENA_ACHIEVEMENT_TYPES.map((type) => ({
    type,
    title: ARENA_ACHIEVEMENT_COPY[type].title,
    detail: ARENA_ACHIEVEMENT_COPY[type].detail,
    earned: earned[type],
  }));
}

export function countArenaWinsForAthlete(
  rows: readonly ArenaSeasonCompetitionRow[],
  competitorKey: string
): number {
  const byMatch = new Map<string, ArenaSeasonCompetitionRow[]>();
  for (const row of rows) {
    if (!crewEligibleMatchTypes().includes(row.matchType)) continue;
    if (!isLeaderboardEligible({ score: row.score, measurementClass: row.measurementClass })) {
      continue;
    }
    if (row.disqualified) continue;
    const list = byMatch.get(row.matchKey) ?? [];
    list.push(row);
    byMatch.set(row.matchKey, list);
  }
  let wins = 0;
  for (const matchRows of byMatch.values()) {
    const ranks = rankMatch(matchRows);
    if (ranks.size >= 2 && ranks.get(competitorKey) === 1) wins += 1;
  }
  return wins;
}
