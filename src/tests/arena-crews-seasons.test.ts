import { describe, expect, it } from "vitest";
import {
  ARENA_CREW_CONTRIBUTION_CAP,
  ARENA_CREW_COUNTED_MEMBERS,
  ARENA_CREW_MAX_MEMBERS,
  aggregateArenaCrewScore,
  arenaCrewFairnessCopy,
  arenaCrewPath,
  canJoinArenaCrew,
  crewEligibleMatchTypes,
} from "@/lib/arena/crew-ui";
import {
  ARENA_ACHIEVEMENT_COPY,
  ARENA_SEASON_FINISH_POINTS,
  ARENA_SEASON_WIN_POINTS,
  countArenaWinsForAthlete,
  evaluateArenaAchievements,
  hasConsecutiveWeekStreak,
  mostImprovedAthleteId,
  pointsForCompetitionMatch,
  rankArenaSeasonCrews,
  rankArenaSeasonIndividuals,
  scoreArenaSeasonAthletes,
  type ArenaSeasonCompetitionRow,
} from "@/lib/arena/season-ui";

function row(
  partial: Partial<ArenaSeasonCompetitionRow> & Pick<ArenaSeasonCompetitionRow, "athleteId" | "matchId" | "score">
): ArenaSeasonCompetitionRow {
  return {
    label: partial.label ?? partial.athleteId,
    crewId: partial.crewId ?? null,
    crewName: partial.crewName ?? null,
    matchType: partial.matchType ?? "live_duel",
    gameSlug: partial.gameSlug ?? "just-lift",
    eventId: partial.eventId ?? null,
    comparableKey: partial.comparableKey ?? "just-lift|camera",
    measurementClass: partial.measurementClass ?? "camera_estimated",
    completedAt: partial.completedAt ?? "2026-09-15T12:00:00Z",
    leaderboardEligible: partial.leaderboardEligible ?? true,
    disqualified: partial.disqualified ?? false,
    ...partial,
  };
}

const season = {
  startsAt: "2026-09-01T00:00:00Z",
  endsAt: "2026-11-24T00:00:00Z",
  eligibleGames: ["just-lift", "react"],
  status: "active" as const,
};

describe("arena crew contribution", () => {
  it("keeps crews at eight and blocks a solo star from ranking the crew", () => {
    expect(ARENA_CREW_MAX_MEMBERS).toBe(8);
    expect(ARENA_CREW_COUNTED_MEMBERS).toBe(4);
    expect(ARENA_CREW_CONTRIBUTION_CAP).toBe(0.4);
    expect(canJoinArenaCrew({ status: "active", memberCount: 8 })).toBe(false);
    expect(canJoinArenaCrew({ status: "active", memberCount: 7 })).toBe(true);
    expect(crewEligibleMatchTypes()).not.toContain("solo");
    const solo = aggregateArenaCrewScore([{ athleteId: "a", label: "A", points: 90 }]);
    expect(solo.ranked).toBe(false);
    expect(solo.score).toBe(0);
    expect(arenaCrewFairnessCopy().detail).toMatch(/40%/);
    expect(arenaCrewPath("abcd2345")).toBe("/crew/ABCD2345");
  });

  it("caps a dominant athlete so teammates still decide the board", () => {
    const stacked = aggregateArenaCrewScore([
      { athleteId: "a", label: "A", points: 100 },
      { athleteId: "b", label: "B", points: 10 },
    ]);
    expect(stacked.ranked).toBe(true);
    expect(stacked.contributions[0]?.capped).toBe(true);
    expect(stacked.contributions[0]?.counted).toBeCloseTo(44);
    expect(stacked.score).toBeCloseTo(54);
    const balanced = aggregateArenaCrewScore([
      { athleteId: "a", label: "A", points: 20 },
      { athleteId: "b", label: "B", points: 18 },
      { athleteId: "c", label: "C", points: 16 },
      { athleteId: "d", label: "D", points: 14 },
      { athleteId: "e", label: "E", points: 5 },
    ]);
    expect(balanced.contributions.find((item) => item.athleteId === "e")?.counted).toBe(0);
    expect(balanced.score).toBe(68);
  });
});

describe("arena season standings", () => {
  it("awards wins from real competition, not solo grinding", () => {
    expect(pointsForCompetitionMatch({ eligibleCount: 1, rank: 1 }).points).toBe(0);
    expect(pointsForCompetitionMatch({ eligibleCount: 2, rank: 1 }).points).toBe(
      ARENA_SEASON_WIN_POINTS
    );
    expect(pointsForCompetitionMatch({ eligibleCount: 3, rank: 2 }).points).toBe(
      ARENA_SEASON_FINISH_POINTS
    );
    const tallies = scoreArenaSeasonAthletes(
      [
        row({ athleteId: "a", matchId: "m1", score: 90, completedAt: "2026-09-10T12:00:00Z" }),
        row({ athleteId: "b", matchId: "m1", score: 70, completedAt: "2026-09-10T12:01:00Z" }),
        row({
          athleteId: "a",
          matchId: "solo1",
          score: 99,
          matchType: "solo",
          completedAt: "2026-09-11T12:00:00Z",
        }),
      ],
      season
    );
    expect(tallies.get("a")?.wins).toBe(1);
    expect(tallies.get("a")?.points).toBe(3);
    expect(tallies.get("b")?.points).toBe(1);
    const individuals = rankArenaSeasonIndividuals(tallies, "a");
    expect(individuals[0]?.athleteId).toBe("a");
    expect(individuals[0]?.isYou).toBe(true);
  });

  it("ranks crews from capped member points, not a single stacked score", () => {
    const standings = rankArenaSeasonCrews({
      members: [
        { crewId: "red", crewName: "Red", athleteId: "a", label: "A", points: 100 },
        { crewId: "red", crewName: "Red", athleteId: "b", label: "B", points: 4 },
        { crewId: "blue", crewName: "Blue", athleteId: "c", label: "C", points: 20 },
        { crewId: "blue", crewName: "Blue", athleteId: "d", label: "D", points: 18 },
        { crewId: "blue", crewName: "Blue", athleteId: "e", label: "E", points: 16 },
      ],
      yourCrewId: "blue",
    });
    expect(standings[0]?.crewId).toBe("blue");
    expect(standings[0]?.isYours).toBe(true);
    expect(standings[1]?.crewId).toBe("red");
    expect(standings[1]!.score).toBeLessThan(standings[0]!.score);
  });
});

describe("arena athletic achievements", () => {
  it("tracks wins, streaks, event titles, and improvement without a battle pass", () => {
    expect(ARENA_ACHIEVEMENT_COPY.first_win.title).toBe("First Win");
    expect(ARENA_ACHIEVEMENT_COPY.crew_champion.title).toBe("Crew Champion");
    const rows = [
      row({ athleteId: "a", matchId: "e1", score: 88, matchType: "event", completedAt: "2026-09-07T12:00:00Z" }),
      row({ athleteId: "b", matchId: "e1", score: 70, matchType: "event", completedAt: "2026-09-07T12:01:00Z" }),
      row({ athleteId: "a", matchId: "m2", score: 60, comparableKey: "k", completedAt: "2026-09-08T12:00:00Z" }),
      row({ athleteId: "c", matchId: "m2", score: 50, comparableKey: "k", completedAt: "2026-09-08T12:01:00Z" }),
      row({ athleteId: "a", matchId: "m3", score: 70, comparableKey: "k", completedAt: "2026-09-15T12:00:00Z" }),
      row({ athleteId: "c", matchId: "m3", score: 50, comparableKey: "k", completedAt: "2026-09-15T12:01:00Z" }),
      row({ athleteId: "a", matchId: "m4", score: 80, comparableKey: "k", completedAt: "2026-09-22T12:00:00Z" }),
      row({ athleteId: "c", matchId: "m4", score: 50, comparableKey: "k", completedAt: "2026-09-22T12:01:00Z" }),
      row({ athleteId: "a", matchId: "m5", score: 90, comparableKey: "k", completedAt: "2026-09-29T12:00:00Z" }),
      row({ athleteId: "c", matchId: "m5", score: 50, comparableKey: "k", completedAt: "2026-09-29T12:01:00Z" }),
    ];
    expect(countArenaWinsForAthlete(rows, "a")).toBe(5);
    expect(hasConsecutiveWeekStreak(rows.filter((item) => item.athleteId === "a").map((item) => item.completedAt))).toBe(
      true
    );
    expect(mostImprovedAthleteId(rows, season)).toBe("a");
    const earned = evaluateArenaAchievements({
      athleteId: "a",
      lifetimeRows: rows,
      seasonRows: rows,
      season: { ...season, status: "complete" },
      crewRank: 1,
    });
    expect(earned.find((item) => item.type === "first_win")?.earned).toBe(true);
    expect(earned.find((item) => item.type === "five_wins")?.earned).toBe(true);
    expect(earned.find((item) => item.type === "new_pr")?.earned).toBe(true);
    expect(earned.find((item) => item.type === "three_week_streak")?.earned).toBe(true);
    expect(earned.find((item) => item.type === "event_champion")?.earned).toBe(true);
    expect(earned.find((item) => item.type === "crew_champion")?.earned).toBe(true);
    expect(earned.find((item) => item.type === "most_improved")?.earned).toBe(true);
    expect(JSON.stringify(earned)).not.toMatch(/battle pass|fantasy|xp grind|wager/i);
  });
});
