"use server";

import { FLAGS } from "@/config/feature-flags";
import {
  ARENA_ACHIEVEMENT_COPY,
  evaluateArenaAchievements,
    isArenaSeasonStatus,
    rankArenaSeasonCrews,
    rankArenaSeasonIndividuals,
    scoreArenaSeasonAthletes,
  type ArenaSeasonAchievement,
  type ArenaSeasonAthleteStanding,
  type ArenaSeasonCrewStanding,
  type ArenaSeasonStatus,
} from "@/lib/arena/season";
import { aggregateArenaCrewScore, arenaCrewFairnessCopy } from "@/lib/arena/crew";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import {
  ensureActiveArenaSeason,
  getArenaSeason,
  grantArenaAchievement,
  listArenaCrewsForAthlete,
  listArenaSeasonCompetitionRows,
} from "@/lib/arena/match-service";

async function getAuthenticatedUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return { supabase, user };
}

const LIFETIME_TYPES = new Set(["first_win", "five_wins", "new_pr", "three_week_streak"]);

export type ArenaSeasonView = {
  seasonId: string;
  name: string;
  startsAt: string;
  endsAt: string;
  status: ArenaSeasonStatus;
  eligibleGames: string[];
  individuals: ArenaSeasonAthleteStanding[];
  crews: ArenaSeasonCrewStanding[];
  achievements: ArenaSeasonAchievement[];
  fairnessDetail: string;
  yourCrewId: string | null;
};

export async function getArenaSeasonViewAction(): Promise<
  { ok: true; view: ArenaSeasonView } | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const seasonId = await ensureActiveArenaSeason(supabase);
    const season = await getArenaSeason(supabase, seasonId);
    if (!season || !isArenaSeasonStatus(season.status)) {
      return { ok: false, error: "Season not found." };
    }
    const rows = await listArenaSeasonCompetitionRows(supabase, seasonId);
    const tallies = scoreArenaSeasonAthletes(rows, {
      startsAt: season.starts_at,
      endsAt: season.ends_at,
      eligibleGames: season.eligible_games,
    });
    const individuals = rankArenaSeasonIndividuals(tallies, user.id);
    const crews = await listArenaCrewsForAthlete(supabase, { athleteId: user.id });
    const yourCrewId = crews.find((row) => row.status === "active")?.id ?? null;
    const crewMembers = [...tallies.entries()].flatMap(([athleteId, tally]) => {
      const sample = rows.find((row) => row.athleteId === athleteId && row.crewId);
      if (!sample?.crewId || !sample.crewName) return [];
      return [
        {
          crewId: sample.crewId,
          crewName: sample.crewName,
          athleteId,
          label: tally.label,
          points: tally.points,
        },
      ];
    });
    const crewStandings = rankArenaSeasonCrews({
      members: crewMembers,
      yourCrewId,
    });
    const yourCrewRank = crewStandings.find((row) => row.isYours)?.rank ?? null;
    const achievements = evaluateArenaAchievements({
      athleteId: user.id,
      lifetimeRows: rows,
      seasonRows: rows,
      season: {
        startsAt: season.starts_at,
        endsAt: season.ends_at,
        eligibleGames: season.eligible_games,
        status: season.status,
      },
      crewRank: yourCrewRank,
    });
    for (const achievement of achievements) {
      if (!achievement.earned) continue;
      try {
        await grantArenaAchievement(supabase, {
          type: achievement.type,
          title: ARENA_ACHIEVEMENT_COPY[achievement.type].title,
          seasonId: LIFETIME_TYPES.has(achievement.type) ? null : season.id,
        });
      } catch {
        // Grant is best-effort. The board still shows the athletic result.
      }
    }
    return {
      ok: true,
      view: {
        seasonId: season.id,
        name: season.name,
        startsAt: season.starts_at,
        endsAt: season.ends_at,
        status: season.status,
        eligibleGames: season.eligible_games,
        individuals,
        crews: crewStandings,
        achievements,
        fairnessDetail: arenaCrewFairnessCopy().detail,
        yourCrewId,
      },
    };
  } catch {
    return { ok: false, error: "Season not available." };
  }
}

export async function getArenaCrewSeasonContributionAction(crewId: string): Promise<
  | { ok: true; contribution: ReturnType<typeof aggregateArenaCrewScore> }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const seasonId = await ensureActiveArenaSeason(supabase);
    const season = await getArenaSeason(supabase, seasonId);
    if (!season || !isArenaSeasonStatus(season.status)) {
      return { ok: false, error: "Season not found." };
    }
    const rows = await listArenaSeasonCompetitionRows(supabase, seasonId);
    const tallies = scoreArenaSeasonAthletes(rows, {
      startsAt: season.starts_at,
      endsAt: season.ends_at,
      eligibleGames: season.eligible_games,
    });
    const members = new Map<string, { athleteId: string; label: string; points: number }>();
    for (const row of rows) {
      if (row.crewId !== crewId) continue;
      const tally = tallies.get(row.athleteId);
      if (!tally) continue;
      members.set(row.athleteId, {
        athleteId: row.athleteId,
        label: tally.label,
        points: tally.points,
      });
    }
    return { ok: true, contribution: aggregateArenaCrewScore([...members.values()]) };
  } catch {
    return { ok: false, error: "Could not load crew scores." };
  }
}
