import { describe, expect, it } from "vitest";
import { buildArenaComparableKey } from "@/lib/arena/result-validity";
import {
  buildArenaRankingBoard,
  canRankArenaResults,
  groupArenaRankingBoards,
  isArenaOpponentMatchType,
  opponentIdsFromSharedMatches,
} from "@/lib/arena/rankings";
import {
  ARENA_EVENT_RECORD_LATER,
  ARENA_RECORD_HEADLINES,
  ARENA_VENUE_RECORD_LATER,
  buildArenaDisplayCard,
  classifyArenaRecordBreak,
  countArenaGamesPlayed,
  eventRecordPlaceholder,
  listArenaEventRecords,
  listArenaPersonalBests,
  listArenaRoomRecords,
  pickArenaKeyRecords,
  roomRecordNotificationFromResults,
  venueRecordPlaceholder,
} from "@/lib/arena/records";
import { buildJustLiftArenaMeta } from "@/lib/arena/just-lift";
import { buildArenaPackMeta } from "@/lib/arena/pack-attempt";
import {
  ARENA_GENERIC_DISPLAY_LABEL,
  arenaDisplayAvatarUrl,
  arenaDisplayLabel,
} from "@/lib/arena/display-identity";

const cameraKey = buildArenaComparableKey({
  gameSlug: "just-lift",
  rulesVersion: "arena-rules-v1",
  scoringVersion: "arena-scoring-v1",
  measurementClass: "camera_estimated",
  extra: { movement: "squat" },
});
const hardwareKey = buildArenaComparableKey({
  gameSlug: "just-lift",
  rulesVersion: "arena-rules-v1",
  scoringVersion: "arena-scoring-v1",
  measurementClass: "connected_hardware",
  extra: { movement: "squat" },
});
const manualKey = buildArenaComparableKey({
  gameSlug: "just-lift",
  rulesVersion: "arena-rules-v1",
  scoringVersion: "arena-scoring-v1",
  measurementClass: "manual",
  extra: { movement: "squat" },
});

describe("arena comparable ranking", () => {
  it("never ranks a manual score against a hardware-verified score", () => {
    expect(
      canRankArenaResults(
        { comparableKey: cameraKey, measurementClass: "camera_estimated", score: 80 },
        { comparableKey: hardwareKey, measurementClass: "connected_hardware", score: 80 }
      )
    ).toBe(false);
    expect(
      canRankArenaResults(
        { comparableKey: manualKey, measurementClass: "manual", score: 99 },
        { comparableKey: cameraKey, measurementClass: "camera_estimated", score: 80 }
      )
    ).toBe(false);
    expect(
      canRankArenaResults(
        { comparableKey: cameraKey, measurementClass: "camera_estimated", score: 80 },
        { comparableKey: cameraKey, measurementClass: "camera_estimated", score: 91 }
      )
    ).toBe(true);
  });

  it("builds opponent boards only from shared matches with the same comparable key", () => {
    const board = buildArenaRankingBoard({
      comparableKey: cameraKey,
      scope: "opponents",
      viewerId: "you",
      rows: [
        {
          athleteId: "you",
          label: "Rex",
          score: 70,
          measurementClass: "camera_estimated",
          comparableKey: cameraKey,
          completedAt: "2026-09-15T12:00:00Z",
        },
        {
          athleteId: "opp",
          label: "Athlete",
          score: 88,
          measurementClass: "camera_estimated",
          comparableKey: cameraKey,
          completedAt: "2026-09-15T12:01:00Z",
        },
        {
          athleteId: "manual-friend",
          label: "Athlete",
          score: 99,
          measurementClass: "manual",
          comparableKey: manualKey,
          completedAt: "2026-09-15T12:02:00Z",
        },
      ],
    });
    expect(board?.entries.map((row) => row.score)).toEqual([88, 70]);
    expect(board?.entries[0]?.isYou).toBe(false);
    expect(board?.measurementClass).toBe("camera_estimated");

    const mixed = buildArenaRankingBoard({
      comparableKey: cameraKey,
      scope: "opponents",
      viewerId: "you",
      rows: [
        {
          athleteId: "you",
          label: "Rex",
          score: 70,
          measurementClass: "camera_estimated",
          comparableKey: cameraKey,
          completedAt: "2026-09-15T12:00:00Z",
        },
        {
          athleteId: "opp",
          label: "Athlete",
          score: 88,
          measurementClass: "connected_hardware",
          comparableKey: cameraKey,
          completedAt: "2026-09-15T12:01:00Z",
        },
      ],
    });
    expect(mixed).toBeNull();
  });

  it("does not invent a friend graph from people you have not scored against", () => {
    expect(isArenaOpponentMatchType("solo")).toBe(false);
    expect(isArenaOpponentMatchType("async_duel")).toBe(true);
    expect(
      opponentIdsFromSharedMatches({
        viewerId: "you",
        matches: [
          { id: "solo-1", matchType: "solo" },
          { id: "duel-1", matchType: "async_duel" },
        ],
        players: [
          { matchId: "solo-1", athleteId: "stranger", joinStatus: "joined" },
          { matchId: "duel-1", athleteId: "you", joinStatus: "joined" },
          { matchId: "duel-1", athleteId: "opp", joinStatus: "joined" },
          { matchId: "duel-1", athleteId: "ghost", joinStatus: "invited" },
        ],
      })
    ).toEqual(["opp"]);
  });

  it("keeps separate boards per game and measurement class", () => {
    const boards = groupArenaRankingBoards({
      scope: "opponents",
      viewerId: "you",
      rows: [
        {
          athleteId: "you",
          label: "Rex",
          score: 70,
          measurementClass: "camera_estimated",
          comparableKey: cameraKey,
          completedAt: "2026-09-15T12:00:00Z",
        },
        {
          athleteId: "opp",
          label: "Athlete",
          score: 60,
          measurementClass: "camera_estimated",
          comparableKey: cameraKey,
          completedAt: "2026-09-15T12:01:00Z",
        },
        {
          athleteId: "you",
          label: "Rex",
          score: 40,
          measurementClass: "connected_hardware",
          comparableKey: hardwareKey,
          completedAt: "2026-09-15T12:02:00Z",
        },
        {
          athleteId: "opp",
          label: "Athlete",
          score: 55,
          measurementClass: "connected_hardware",
          comparableKey: hardwareKey,
          completedAt: "2026-09-15T12:03:00Z",
        },
      ],
    });
    expect(boards).toHaveLength(2);
    expect(new Set(boards.map((board) => board.measurementClass))).toEqual(
      new Set(["camera_estimated", "connected_hardware"])
    );
  });
});

describe("arena records", () => {
  it("stores personal bests per comparable key and skips ineligible sources", () => {
    const meta = buildJustLiftArenaMeta({
      path: "quick",
      objective: "rhythm",
      loadClass: "bodyweight",
      exerciseType: "squat",
      targetBpm: 60,
      measurementClass: "camera_estimated",
    });
    const records = listArenaPersonalBests([
      {
        id: "a1",
        challengeSlug: "just-lift",
        challengeName: "Just Lift",
        exerciseType: "squat",
        rhythmScore: 70,
        movementScore: 40,
        source: "pose",
        rawOutput: { arena: meta },
      },
      {
        id: "a2",
        challengeSlug: "just-lift",
        challengeName: "Just Lift",
        exerciseType: "squat",
        rhythmScore: 82,
        movementScore: 40,
        source: "pose",
        rawOutput: { arena: meta },
      },
      {
        id: "demo",
        challengeSlug: "just-lift",
        challengeName: "Just Lift",
        exerciseType: "squat",
        rhythmScore: 99,
        movementScore: 99,
        source: "demo",
        rawOutput: { arena: meta },
      },
    ]);
    expect(records).toHaveLength(1);
    expect(records[0]?.score).toBe(82);
    expect(records[0]?.scope).toBe("personal");
  });

  it("keeps room, event, and later venue records on separate scopes", () => {
    const rooms = listArenaRoomRecords([
      {
        comparableKey: cameraKey,
        score: 91,
        measurementClass: "camera_estimated",
        holderLabel: "Athlete",
        roomId: "room-1",
      },
      {
        comparableKey: cameraKey,
        score: 70,
        measurementClass: "camera_estimated",
        holderLabel: "Rex",
        roomId: "room-1",
      },
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.score).toBe(91);
    expect(rooms[0]?.scope).toBe("room");

    expect(listArenaEventRecords([])).toEqual([]);
    expect(eventRecordPlaceholder().available).toBe(false);
    expect(eventRecordPlaceholder().laterLabel).toBe(ARENA_EVENT_RECORD_LATER);
    expect(venueRecordPlaceholder().available).toBe(false);
    expect(venueRecordPlaceholder().laterLabel).toBe(ARENA_VENUE_RECORD_LATER);
    expect(venueRecordPlaceholder().laterLabel).toMatch(/Athlete Houze venues are not assumed/);
  });

  it("flashes a short NEW ROOM RECORD state only when the latest eligible score is the high", () => {
    expect(ARENA_RECORD_HEADLINES.room).toBe("NEW ROOM RECORD");
    expect(
      classifyArenaRecordBreak({
        previousBest: 70,
        nextScore: 88,
        eligible: true,
        scope: "room",
      })
    ).toBe("room");
    expect(
      classifyArenaRecordBreak({
        previousBest: 90,
        nextScore: 88,
        eligible: true,
        scope: "room",
      })
    ).toBeNull();
    expect(
      classifyArenaRecordBreak({
        previousBest: null,
        nextScore: 88,
        eligible: false,
        scope: "room",
      })
    ).toBeNull();

    const notice = roomRecordNotificationFromResults({
      labels: new Map([["you", "Rex"]]),
      results: [
        {
          athleteId: "opp",
          score: 70,
          completedAt: "2026-09-15T12:00:00Z",
          comparableKey: cameraKey,
          measurementClass: "camera_estimated",
        },
        {
          athleteId: "you",
          score: 88,
          completedAt: "2026-09-15T12:01:00Z",
          comparableKey: cameraKey,
          measurementClass: "camera_estimated",
        },
      ],
    });
    expect(notice).toEqual({ label: "Rex", score: 88, headline: "NEW ROOM RECORD" });
  });

  it("builds a lightweight display identity without biography or legal names", () => {
    const pack = buildArenaPackMeta({ gameSlug: "react", measurementClass: "local_device" });
    expect(pack).not.toBeNull();
    const personal = listArenaPersonalBests([
      {
        id: "r1",
        challengeSlug: "react",
        challengeName: "React",
        exerciseType: "reaction",
        rhythmScore: null,
        movementScore: 812,
        source: "heuristic",
        rawOutput: { arena: pack },
      },
    ]);
    const card = buildArenaDisplayCard({
      identity: {
        displayName: "Rex",
        ageBand: "18_plus",
        profileSharingEnabled: true,
      },
      avatarUrl: "https://cdn.example/avatar.png",
      records: personal,
      gamesPlayed: countArenaGamesPlayed({
        attempts: [
          {
            id: "r1",
            challengeSlug: "react",
            challengeName: "React",
            exerciseType: "reaction",
            rhythmScore: null,
            movementScore: 812,
            source: "heuristic",
            rawOutput: { arena: pack },
          },
        ],
        matchGameSlugs: ["just-lift"],
      }),
    });
    expect(card.label).toBe("Rex");
    expect(card.avatarUrl).toBe("https://cdn.example/avatar.png");
    expect(card.rankLater).toBe(true);
    expect(card.gamesPlayed).toBe(2);
    expect(pickArenaKeyRecords(personal)[0]?.gameSlug).toBe("react");
    expect(arenaDisplayLabel({
      displayName: "Legal Name",
      ageBand: "16_to_17",
      profileSharingEnabled: true,
    })).toBe(ARENA_GENERIC_DISPLAY_LABEL);
    expect(
      arenaDisplayAvatarUrl({
        label: ARENA_GENERIC_DISPLAY_LABEL,
        avatarUrl: "https://cdn.example/avatar.png",
      })
    ).toBeNull();
  });
});
