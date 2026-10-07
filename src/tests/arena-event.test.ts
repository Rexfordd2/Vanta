import { describe, expect, it } from "vitest";
import { ARENA_GENERIC_DISPLAY_LABEL } from "@/lib/arena/display-identity";
import { isArenaDisplayPath } from "@/lib/arena/party-ui";
import {
  ARENA_EVENT_DEFAULT_CAPACITY,
  ARENA_EVENT_MAX_PLAYERS,
  ARENA_EVENT_MIN_PLAYERS,
  arenaEventChampion,
  arenaEventFormatCopy,
  arenaEventGameLabel,
  arenaEventPath,
  arenaEventPhaseLabel,
  arenaEventPodium,
  arenaEventResultShareText,
  arenaEventShareCard,
  arenaEventJoinAllowsEnter,
  buildArenaEventDisplayProjection,
  buildArenaEventRulesPayload,
  canHostRewriteCanonicalScore,
  canJoinArenaEvent,
  canStartArenaEventGame,
  clampArenaEventCapacity,
  clampArenaEventFinalists,
  isSilentScoreRewriteAction,
  matchTypeForArenaEvent,
  pickQualifierFinalists,
  rankEventLeaderboard,
  venueAudioCueCopy,
} from "@/lib/arena/event-ui";

describe("arena event formats", () => {
  it("keeps open leaderboard and qualifier/final without extra bracket logic", () => {
    expect(arenaEventFormatCopy("open_leaderboard").label).toMatch(/Open leaderboard/i);
    expect(arenaEventFormatCopy("qualifier_final").detail).toMatch(/top N/i);
    expect(arenaEventPhaseLabel({ format: "open_leaderboard", status: "live" })).toBe(
      "Open board"
    );
    expect(arenaEventPhaseLabel({ format: "qualifier_final", status: "final" })).toBe("Final");
    expect(matchTypeForArenaEvent()).toBe("event");
    expect(clampArenaEventCapacity(1)).toBe(ARENA_EVENT_MIN_PLAYERS);
    expect(clampArenaEventCapacity(99)).toBe(ARENA_EVENT_MAX_PLAYERS);
    expect(clampArenaEventCapacity(Number.NaN)).toBe(ARENA_EVENT_DEFAULT_CAPACITY);
    expect(clampArenaEventFinalists(12)).toBe(8);
  });

  it("allows late join during live qualifier/open, not during the final", () => {
    expect(
      canJoinArenaEvent({
        status: "lobby",
        format: "open_leaderboard",
        memberCount: 4,
        capacity: 24,
      })
    ).toBe(true);
    expect(
      canJoinArenaEvent({
        status: "live",
        format: "open_leaderboard",
        memberCount: 4,
        capacity: 24,
      })
    ).toBe(true);
    expect(
      canJoinArenaEvent({
        status: "final",
        format: "qualifier_final",
        memberCount: 4,
        capacity: 24,
      })
    ).toBe(false);
    expect(arenaEventJoinAllowsEnter("already_joined")).toBe(true);
    expect(canStartArenaEventGame({ memberCount: 1, status: "lobby" })).toBe(false);
    expect(canStartArenaEventGame({ memberCount: 2, status: "lobby" })).toBe(true);
  });
});

describe("arena event scoring honesty", () => {
  it("never lets a host rewrite a canonical score", () => {
    expect(canHostRewriteCanonicalScore()).toBe(false);
    expect(isSilentScoreRewriteAction("set_score")).toBe(true);
    expect(isSilentScoreRewriteAction("flag_attempt")).toBe(false);
  });

  it("ranks eligible scores and drops disqualified athletes", () => {
    const ranked = rankEventLeaderboard([
      { label: "A", score: 70, seedOrder: 1 },
      { label: "B", score: 91, seedOrder: 2, disqualified: true },
      { label: "C", score: 80, seedOrder: 3 },
      { label: "D", score: null, seedOrder: 4 },
    ]);
    expect(ranked.map((row) => row.label)).toEqual(["C", "A", "D"]);
    expect(ranked[0]?.rank).toBe(1);
    expect(ranked[0]?.score).toBe(80);
    const finalists = pickQualifierFinalists(ranked, 2);
    expect(finalists.map((row) => row.label)).toEqual(["C", "A"]);
    expect(arenaEventChampion(ranked)?.label).toBe("C");
    expect(arenaEventPodium(ranked).map((row) => row.rank)).toEqual([1, 2]);
  });
});

describe("arena event display and share", () => {
  it("hashes event codes and keeps the projector payload free of private fields", () => {
    expect(arenaEventPath("abcd2345")).toBe("/event/ABCD2345");
    expect(isArenaDisplayPath("/app/arena/event/abc/display")).toBe(true);
    expect(isArenaDisplayPath("/app/arena/event/abc")).toBe(false);
    expect(arenaEventGameLabel("just-lift")).toBe("Just Lift");
    expect(venueAudioCueCopy(false).label).toMatch(/Venue-safe/);
    const share = arenaEventShareCard("ABCD2345", "https://vanta.test/event/ABCD2345");
    expect(share.shareText).toMatch(/No cash prizes/);
    expect(share.qr.modules.length).toBeGreaterThan(8);
    const view = buildArenaEventDisplayProjection({
      eventName: "Friday Night",
      locationLabel: "Rented gym",
      format: "open_leaderboard",
      status: "live",
      game: "Just Lift",
      phaseLabel: "Open board",
      currentAthlete: ARENA_GENERIC_DISPLAY_LABEL,
      currentScore: 81,
      nextAthlete: ARENA_GENERIC_DISPLAY_LABEL,
      leaderboard: [{ label: ARENA_GENERIC_DISPLAY_LABEL, score: 81, rank: 1 }],
      recordNotification: { label: ARENA_GENERIC_DISPLAY_LABEL, score: 81 },
      sponsorLabel: "Local gym",
      venueAudioCues: false,
    });
    expect(view.sponsorLabel).toBe("Local gym");
    expect(view.venueAudioCues).toBe(false);
    expect(buildArenaEventRulesPayload({ "just-lift": { gameSlug: "just-lift" } })).toEqual({
      byGame: { "just-lift": { gameSlug: "just-lift" } },
    });
    expect(
      arenaEventResultShareText({
        eventName: "Friday Night",
        championLabel: ARENA_GENERIC_DISPLAY_LABEL,
        yourPlace: 2,
        yourScoreLabel: "70",
      })
    ).toMatch(/No cash prizes/);
  });
});
