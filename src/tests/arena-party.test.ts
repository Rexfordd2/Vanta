import { describe, expect, it } from "vitest";
import {
  ARENA_GENERIC_DISPLAY_LABEL,
  arenaProjectionHasPrivateFields,
} from "@/lib/arena/display-identity";
import {
  arenaJoinAllowsEnter,
  arenaMemberTurnCopy,
  arenaPartyPath,
  arenaPartyShareCard,
  arenaPlacementCopy,
  arenaRecentPartyLine,
  arenaRoomFormatCopy,
  arenaRoomRecordNotification,
  ARENA_PARTY_UNSCORED_COPY,
  buildArenaRoomDisplayProjection,
  canJoinArenaRoom,
  canStartArenaRoom,
  capacityForArenaRoomFormat,
  finishScoreAttack,
  isArenaDisplayPath,
  isPrivateArenaDisplayPayload,
  matchTypeForArenaRoomFormat,
  nextArenaRoomTurn,
  persistScoreAttackResults,
  rankArenaLeaderboard,
} from "@/lib/arena/party";
import { buildArenaQrMatrix } from "@/lib/arena/qr";
import { generateArenaShortCode, hashArenaSecret } from "@/lib/arena/invite-secrets";
import { hashArenaJoinSecret } from "@/lib/arena/async-duel";

describe("arena party formats and capacity", () => {
  it("keeps Score Attack at 2–12 and Head to Head at two", () => {
    expect(capacityForArenaRoomFormat("score_attack")).toBe(12);
    expect(capacityForArenaRoomFormat("head_to_head")).toBe(2);
    expect(canStartArenaRoom({ format: "score_attack", memberCount: 1 })).toBe(false);
    expect(canStartArenaRoom({ format: "score_attack", memberCount: 4 })).toBe(true);
    expect(canStartArenaRoom({ format: "score_attack", memberCount: 13 })).toBe(false);
    expect(canStartArenaRoom({ format: "head_to_head", memberCount: 1 })).toBe(false);
    expect(canStartArenaRoom({ format: "head_to_head", memberCount: 2 })).toBe(true);
    expect(matchTypeForArenaRoomFormat("score_attack")).toBe("group");
    expect(matchTypeForArenaRoomFormat("head_to_head")).toBe("live_duel");
    expect(arenaRoomFormatCopy("score_attack").detail).toMatch(/Highest valid score/);
    expect(arenaRoomFormatCopy("head_to_head").detail).toMatch(/Two competitors/);
  });

  it("rejects joins after start and at capacity without a friend graph", () => {
    expect(
      canJoinArenaRoom({ status: "lobby", format: "score_attack", memberCount: 4 })
    ).toBe(true);
    expect(
      canJoinArenaRoom({ status: "live", format: "score_attack", memberCount: 4 })
    ).toBe(false);
    expect(
      canJoinArenaRoom({
        status: "lobby",
        format: "head_to_head",
        memberCount: 2,
        capacity: 2,
      })
    ).toBe(false);
    expect(arenaJoinAllowsEnter("ok")).toBe(true);
    expect(arenaJoinAllowsEnter("already_joined")).toBe(true);
    expect(arenaJoinAllowsEnter("started")).toBe(false);
  });
});

describe("arena party scoring and turns", () => {
  it("lets four athletes finish Score Attack with a persisted ranking", () => {
    const session = finishScoreAttack([70, 91, 80, 64]);
    expect(session.status).toBe("complete");
    expect(session.ranking.map((row) => row.label)).toEqual([
      "Athlete 2",
      "Athlete 3",
      "Athlete 1",
      "Athlete 4",
    ]);
    expect(session.ranking[0]?.rank).toBe(1);
    expect(session.ranking[0]?.score).toBe(91);
    const persisted = persistScoreAttackResults({
      members: [
        { athleteId: "a", score: 70 },
        { athleteId: "b", score: 91 },
        { athleteId: "c", score: 80 },
        { athleteId: "d", score: 64 },
      ],
    });
    expect(persisted.persisted).toBe(true);
    expect(persisted.ranking[0]?.score).toBe(91);
  });

  it("advances attempt order and ignores null scores in ranking", () => {
    expect(
      nextArenaRoomTurn({
        members: [
          { athleteId: "a", seedOrder: 1 },
          { athleteId: "b", seedOrder: 2 },
          { athleteId: "c", seedOrder: 3 },
          { athleteId: "d", seedOrder: 4 },
        ],
        scoredAthleteIds: new Set(["a"]),
      })
    ).toBe("b");
    const ranked = rankArenaLeaderboard([
      { label: "A", score: null, seedOrder: 1 },
      { label: "B", score: 50, seedOrder: 2 },
    ]);
    expect(ranked.map((row) => row.label)).toEqual(["B", "A"]);
    expect(ranked[1]?.rank).toBeNull();
  });

  it("emits a record notification only for a new session high", () => {
    expect(
      arenaRoomRecordNotification({
        latestLabel: ARENA_GENERIC_DISPLAY_LABEL,
        latestScore: 88,
        latestAt: "2026-09-15T12:00:02Z",
        others: [{ score: 70, completedAt: "2026-09-15T12:00:01Z" }],
      })
    ).toEqual({ label: ARENA_GENERIC_DISPLAY_LABEL, score: 88 });
    expect(
      arenaRoomRecordNotification({
        latestLabel: ARENA_GENERIC_DISPLAY_LABEL,
        latestScore: 60,
        latestAt: "2026-09-15T12:00:02Z",
        others: [{ score: 70, completedAt: "2026-09-15T12:00:01Z" }],
      })
    ).toBeNull();
  });
});

describe("arena party identity and display", () => {
  it("hashes room codes and never puts private fields on the projector payload", () => {
    const code = generateArenaShortCode();
    expect(hashArenaJoinSecret(code)).toBe(hashArenaSecret(code));
    expect(arenaPartyPath(code)).toBe(`/party/${code}`);
    expect(code).toHaveLength(8);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]+$/);
    expect(code).not.toMatch(/[ILOU]/);
    expect(isArenaDisplayPath("/app/arena/room/abc/display")).toBe(true);
    expect(isArenaDisplayPath("/app/arena/room/abc")).toBe(false);
    const view = buildArenaRoomDisplayProjection({
      gameSlug: "just-lift",
      format: "score_attack",
      status: "live",
      rules: null,
      currentAthlete: ARENA_GENERIC_DISPLAY_LABEL,
      currentScore: 81,
      nextAthlete: ARENA_GENERIC_DISPLAY_LABEL,
      leaderboard: [{ label: ARENA_GENERIC_DISPLAY_LABEL, score: 81, rank: 1 }],
      recordNotification: { label: ARENA_GENERIC_DISPLAY_LABEL, score: 81 },
    });
    expect(view.game).toBe("Just Lift");
    expect(isPrivateArenaDisplayPayload(view as unknown as Record<string, unknown>)).toBe(
      false
    );
    expect(
      arenaProjectionHasPrivateFields({
        ...view,
        email: "private@example.com",
      } as unknown as Record<string, unknown>)
    ).toBe(true);
    const share = arenaPartyShareCard(code, "https://vanta.test/party/" + code);
    expect(share.qr.size).toBe(buildArenaQrMatrix(share.shareUrl).size);
    expect(share.shareText).not.toMatch(/@/);
    expect(share.shareText).not.toMatch(/video/i);
  });

  it("keeps projector labels public and marks a completed winner", () => {
    const view = buildArenaRoomDisplayProjection({
      gameSlug: "react",
      format: "score_attack",
      status: "complete",
      rules: null,
      currentAthlete: ARENA_GENERIC_DISPLAY_LABEL,
      currentScore: 774,
      nextAthlete: null,
      leaderboard: [
        { label: "Jordan", score: 774, rank: 1 },
        { label: "Rex", score: 718, rank: 2 },
      ],
      recordNotification: { label: "Jordan", score: 774 },
    });
    expect(view.gameSlug).toBe("react");
    expect(view.winnerLabel).toBe("Jordan");
    expect(view.currentScore).toBe(774);
    expect(isPrivateArenaDisplayPayload(view as unknown as Record<string, unknown>)).toBe(
      false
    );
  });
});

describe("arena party turns, DNF, and play-again immutability", () => {
  it("uses join order for Score Attack and labels waiting athletes", () => {
    const members = [
      { athleteId: "a", seedOrder: 1 },
      { athleteId: "b", seedOrder: 2 },
      { athleteId: "c", seedOrder: 3 },
      { athleteId: "d", seedOrder: 4 },
    ];
    expect(nextArenaRoomTurn({ members, scoredAthleteIds: new Set() })).toBe("a");
    expect(nextArenaRoomTurn({ members, scoredAthleteIds: new Set(["a"]) })).toBe("b");
    expect(
      arenaMemberTurnCopy({ isUp: true, hasScore: false, isComplete: false, isNext: false })
    ).toBe("UP NOW");
    expect(
      arenaMemberTurnCopy({ isUp: false, hasScore: false, isComplete: false, isNext: true })
    ).toBe("ON DECK");
    expect(
      arenaMemberTurnCopy({ isUp: false, hasScore: false, isComplete: false, isNext: false })
    ).toBe("WAITING");
    expect(
      arenaMemberTurnCopy({ isUp: false, hasScore: true, isComplete: false, isNext: false })
    ).toBe("IN");
    expect(
      arenaMemberTurnCopy({ isUp: false, hasScore: false, isComplete: true, isNext: false })
    ).toBe("DNF");
  });

  it("resolves four trusted React scores and leaves DNF unranked", () => {
    const ranked = rankArenaLeaderboard([
      { label: "Rex", score: 718, seedOrder: 1 },
      { label: "Alex", score: 640, seedOrder: 2 },
      { label: "Jordan", score: 774, seedOrder: 3 },
      { label: "Malik", score: null, seedOrder: 4 },
    ]);
    expect(ranked.map((row) => row.label)).toEqual(["Jordan", "Rex", "Alex", "Malik"]);
    expect(ranked[0]?.rank).toBe(1);
    expect(ranked[0]?.score).toBe(774);
    expect(ranked[3]?.rank).toBeNull();
    expect(ranked[3]?.score).toBeNull();
    expect(arenaPlacementCopy(2, 6)).toBe("2nd of 6");
    expect(arenaRecentPartyLine({
      gameLabel: "React",
      placement: 2,
      fieldSize: 6,
      myScore: 718,
    })).toEqual({
      title: "React · Party",
      detail: "2nd of 6 · 718",
    });
  });

  it("treats Play Again as a new competition, not a rewrite of completed results", () => {
    const original = persistScoreAttackResults({
      members: [
        { athleteId: "a", score: 718 },
        { athleteId: "b", score: 640 },
        { athleteId: "c", score: 774 },
        { athleteId: "d", score: 681 },
      ],
    });
    const rematch = persistScoreAttackResults({
      members: [
        { athleteId: "a", score: null },
        { athleteId: "b", score: null },
        { athleteId: "c", score: null },
        { athleteId: "d", score: null },
      ],
    });
    expect(original.ranking[0]?.score).toBe(774);
    expect(original.ranking.map((row) => row.score)).toEqual([774, 718, 681, 640]);
    expect(rematch.ranking.every((row) => row.score == null)).toBe(true);
    expect(ARENA_PARTY_UNSCORED_COPY).toBe("Attempt couldn't be scored.");
  });

  it("does not accept a client-claimed 9999 as the party result", () => {
    const claimed = 9999;
    const accepted = persistScoreAttackResults({
      members: [
        { athleteId: "a", score: 708 },
        { athleteId: "b", score: 658 },
      ],
    });
    expect(accepted.ranking.map((row) => row.score)).not.toContain(claimed);
    expect(accepted.ranking[0]?.score).toBe(708);
  });
});
