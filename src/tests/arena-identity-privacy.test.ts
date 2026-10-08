import { describe, expect, it } from "vitest";
import { aggregateArenaCrewScore } from "@/lib/arena/crew-ui";
import {
  ARENA_GENERIC_DISPLAY_LABEL,
  arenaDisplayLabel,
  arenaProjectionLeaksAthleteIds,
} from "@/lib/arena/display-identity";
import { arenaCrewSeatKey, arenaSeasonCompetitorKey } from "@/lib/arena/season-keys";
import {
  rankArenaSeasonCrews,
  rankArenaSeasonIndividuals,
  scoreArenaSeasonAthletes,
  type ArenaSeasonCompetitionRow,
} from "@/lib/arena/season-ui";

const SEASON = "5b8f3c1e-0f6a-4c7e-9d0a-0a1b2c3d4e5f";
const ATHLETE_A = "11111111-2222-4333-8444-555555555555";
const ATHLETE_B = "66666666-7777-4888-9999-aaaaaaaaaaaa";

function seasonRow(
  competitorKey: string,
  matchKey: string,
  score: number,
  extra: Partial<ArenaSeasonCompetitionRow> = {}
): ArenaSeasonCompetitionRow {
  return {
    competitorKey,
    isYou: false,
    label: ARENA_GENERIC_DISPLAY_LABEL,
    crewId: null,
    crewName: null,
    matchKey,
    matchType: "live_duel",
    gameSlug: "just-lift",
    eventKey: null,
    score,
    comparableKey: "just-lift|camera",
    measurementClass: "camera_estimated",
    completedAt: "2026-09-15T12:00:00Z",
    leaderboardEligible: true,
    disqualified: false,
    ...extra,
  };
}

describe("arena season competitor keys", () => {
  it("derives a 24-hex opaque key that never contains the athlete id", () => {
    const key = arenaSeasonCompetitorKey(SEASON, ATHLETE_A);
    expect(key).toMatch(/^[0-9a-f]{24}$/);
    expect(key).not.toContain(ATHLETE_A.slice(0, 8));
    expect(arenaSeasonCompetitorKey(SEASON, ATHLETE_A)).toBe(key);
  });

  it("separates athletes and seasons so keys cannot be joined across seasons", () => {
    const other = "9e8d7c6b-5a49-4382-9170-6f5e4d3c2b1a";
    expect(arenaSeasonCompetitorKey(SEASON, ATHLETE_A)).not.toBe(
      arenaSeasonCompetitorKey(SEASON, ATHLETE_B)
    );
    expect(arenaSeasonCompetitorKey(SEASON, ATHLETE_A)).not.toBe(
      arenaSeasonCompetitorKey(other, ATHLETE_A)
    );
  });

  it("matches the database expression for a fixed vector", () => {
    expect(arenaSeasonCompetitorKey("s", "a")).toBe("0c3df1aeccffe9f22868c868");
  });

  it("uses seat keys for crew members", () => {
    expect(arenaCrewSeatKey(3)).toBe("seat-3");
  });
});

describe("arena standings carry no athlete ids", () => {
  it("season individual standings expose labels and opaque keys only", () => {
    const keyA = arenaSeasonCompetitorKey(SEASON, ATHLETE_A);
    const keyB = arenaSeasonCompetitorKey(SEASON, ATHLETE_B);
    const rows = [
      seasonRow(keyA, "mk1", 90, { isYou: true }),
      seasonRow(keyB, "mk1", 70, { completedAt: "2026-09-15T12:01:00Z" }),
    ];
    const tallies = scoreArenaSeasonAthletes(rows, {
      startsAt: "2026-09-01T00:00:00Z",
      endsAt: "2026-11-24T00:00:00Z",
      eligibleGames: ["just-lift"],
    });
    const standings = rankArenaSeasonIndividuals(tallies, keyA);
    expect(standings[0]?.isYou).toBe(true);
    expect(standings.every((row) => row.label === ARENA_GENERIC_DISPLAY_LABEL)).toBe(true);
    expect(arenaProjectionLeaksAthleteIds(standings)).toBe(false);
    expect(JSON.stringify(standings)).not.toContain(ATHLETE_A);
    expect(JSON.stringify(standings)).not.toContain(ATHLETE_B);
  });

  it("crew standings and contributions use crew ids and seat keys", () => {
    const crews = rankArenaSeasonCrews({
      members: [
        { crewId: "c1", crewName: "Red", competitorKey: "k1", label: "A", points: 10 },
        { crewId: "c1", crewName: "Red", competitorKey: "k2", label: "B", points: 8 },
      ],
    });
    expect(arenaProjectionLeaksAthleteIds(crews)).toBe(false);
    const contribution = aggregateArenaCrewScore([
      { memberKey: arenaCrewSeatKey(1), label: "A", points: 10 },
      { memberKey: arenaCrewSeatKey(2), label: "B", points: 8 },
    ]);
    expect(contribution.contributions.map((row) => row.memberKey)).toEqual(["seat-1", "seat-2"]);
    expect(arenaProjectionLeaksAthleteIds(contribution)).toBe(false);
  });

  it("flags athlete id keys and stray uuids at any depth", () => {
    expect(arenaProjectionLeaksAthleteIds({ members: [{ athleteId: ATHLETE_A }] })).toBe(true);
    expect(arenaProjectionLeaksAthleteIds({ rows: [{ owner: ATHLETE_A }] })).toBe(true);
    expect(arenaProjectionLeaksAthleteIds({ rows: [{ current_turn_athlete_id: "x" }] })).toBe(true);
    expect(
      arenaProjectionLeaksAthleteIds({ roomId: ATHLETE_A, label: "Athlete" }, { allowUuidValues: ["roomId"] })
    ).toBe(false);
  });
});

describe("arena display labels", () => {
  it("shows a name only for opted-in adults", () => {
    expect(
      arenaDisplayLabel({ displayName: "Sam", ageBand: "18_plus", profileSharingEnabled: true })
    ).toBe("Sam");
    expect(
      arenaDisplayLabel({ displayName: "Sam", ageBand: "18_plus", profileSharingEnabled: false })
    ).toBe(ARENA_GENERIC_DISPLAY_LABEL);
    expect(
      arenaDisplayLabel({ displayName: "Sam", ageBand: "16_to_17", profileSharingEnabled: true })
    ).toBe(ARENA_GENERIC_DISPLAY_LABEL);
    expect(
      arenaDisplayLabel({ displayName: "Sam", ageBand: null, profileSharingEnabled: true })
    ).toBe(ARENA_GENERIC_DISPLAY_LABEL);
  });
});
