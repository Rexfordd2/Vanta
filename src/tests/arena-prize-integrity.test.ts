import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ARENA_ROOM_TURN_TIMEOUT_MS,
  arenaFailedAttemptView,
  arenaMemberTurnCopy,
  arenaRoomTurnRecovery,
  nextArenaRoomTurn,
} from "@/lib/arena/party-ui";
import {
  REACT_DELAY_MIN_MS,
  REACT_HUMAN_FLOOR_MS,
  adjudicateReactRounds,
  type ReactRoundOutcome,
} from "@/lib/arena/react-game";
import { captureBindingAuthority } from "@/lib/game/attempt-provenance";
import { evaluateArenaResultIntegrity } from "@/lib/arena/prize-integrity";

const readSrc = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("react adjudication on the server", () => {
  const rounds = (reactionMs: number): ReactRoundOutcome[] =>
    Array.from({ length: 5 }, () => ({ status: "valid", delayMs: 2_000, reactionMs }));

  it("accepts a plausible session", () => {
    const result = adjudicateReactRounds(rounds(250), { startedAtMs: 0, submittedAtMs: 60_000 });
    expect(result.ok).toBe(true);
  });

  it("turns sub-human taps into false starts", () => {
    const result = adjudicateReactRounds(rounds(REACT_HUMAN_FLOOR_MS - 1), {
      startedAtMs: 0,
      submittedAtMs: 60_000,
    });
    expect(result.ok && result.rounds.every((round) => round.status === "false_start")).toBe(true);
  });

  it("rejects wrong round counts, forged delays, and impossible timing", () => {
    expect(adjudicateReactRounds(rounds(250).slice(0, 4), { startedAtMs: 0, submittedAtMs: 60_000 })).toEqual({
      ok: false,
      reason: "round_count",
    });
    const forged = rounds(250).map((round) => ({ ...round, delayMs: REACT_DELAY_MIN_MS - 1 }));
    expect(adjudicateReactRounds(forged, { startedAtMs: 0, submittedAtMs: 60_000 })).toEqual({
      ok: false,
      reason: "delay_range",
    });
    expect(adjudicateReactRounds(rounds(250), { startedAtMs: 0, submittedAtMs: 1_000 })).toEqual({
      ok: false,
      reason: "too_fast",
    });
  });
});

describe("capture binding", () => {
  const input = { athleteId: "a", attemptCreatedAt: "2026-10-07T12:00:00Z" };
  const fresh = {
    captureOwnerId: "a",
    captureCreatedAt: "2026-10-07T12:01:00Z",
    analysisProvenance: "server_pose",
    claimedByOtherAttempt: false,
  };

  it("binds a fresh, owned, server-scored capture", () => {
    expect(captureBindingAuthority(input, fresh)).toBe("server_analysis");
  });

  it("treats someone else's, older, client-scored, or reused captures as practice", () => {
    expect(captureBindingAuthority(input, { ...fresh, captureOwnerId: "b" })).toBe("practice");
    expect(captureBindingAuthority(input, { ...fresh, captureCreatedAt: "2026-10-07T11:59:00Z" })).toBe(
      "practice"
    );
    expect(captureBindingAuthority(input, { ...fresh, analysisProvenance: "client_metrics" })).toBe("practice");
    expect(captureBindingAuthority(input, { ...fresh, claimedByOtherAttempt: true })).toBe("practice");
  });
});

describe("prize integrity", () => {
  it("never marks any result prize eligible today", () => {
    for (const scoreAuthority of ["server_analysis", "server_local_device", "server_copy"] as const) {
      const result = evaluateArenaResultIntegrity({
        scoreAuthority,
        scoreStatus: "finalized",
        measurementClass: "camera_estimated",
        identityVerified: true,
        independentlyReviewed: true,
      });
      expect(result.prizeEligible).toBe(false);
      expect(result.competitionEligible).toBe(true);
    }
  });

  it("explains the blockers honestly", () => {
    const camera = evaluateArenaResultIntegrity({
      scoreAuthority: "server_analysis",
      scoreStatus: "finalized",
      measurementClass: "camera_estimated",
    });
    expect(camera.blockers).toEqual(
      expect.arrayContaining(["client_pose_evidence", "no_identity_verification", "no_independent_review"])
    );
    const react = evaluateArenaResultIntegrity({
      scoreAuthority: "server_local_device",
      scoreStatus: "finalized",
      measurementClass: "local_device",
    });
    expect(react.blockers).toContain("local_device_timing");
  });

  it("keeps legacy, practice, pending, and manual scores out of competition", () => {
    expect(
      evaluateArenaResultIntegrity({ scoreAuthority: "legacy", scoreStatus: "legacy", measurementClass: "camera_estimated" })
        .competitionEligible
    ).toBe(false);
    expect(
      evaluateArenaResultIntegrity({ scoreAuthority: "practice", scoreStatus: "finalized", measurementClass: "camera_estimated" })
        .blockers
    ).toContain("not_server_scored");
    expect(
      evaluateArenaResultIntegrity({ scoreAuthority: "pending", scoreStatus: "pending", measurementClass: null })
        .competitionEligible
    ).toBe(false);
    expect(
      evaluateArenaResultIntegrity({ scoreAuthority: "server_analysis", scoreStatus: "finalized", measurementClass: "manual" })
        .competitionEligible
    ).toBe(false);
  });

  it("is never rendered as a verified badge and no cash surfaces exist", () => {
    const evaluator = readSrc("src/lib/arena/prize-integrity.ts");
    expect(evaluator).toContain("prizeEligible: false");
    const components = ["arena-room-screen.tsx", "arena-season-screen.tsx", "arena-rankings-screen.tsx"].map((file) =>
      readSrc(`src/components/arena/${file}`)
    );
    for (const source of components) {
      expect(source).not.toMatch(/prize eligible|verified badge|wager|deposit|stake/i);
    }
  });
});

describe("stalled party room recovery", () => {
  const live = {
    roomStatus: "live" as const,
    hasCurrentTurn: true,
    currentTurnClosed: false,
    isYouUp: false,
    isHost: false,
    turnStartedAt: "2026-10-07T12:00:00.000Z",
    nowMs: Date.parse("2026-10-07T12:01:00.000Z"),
  };

  it("shows a deadline five minutes after the turn starts", () => {
    const recovery = arenaRoomTurnRecovery(live);
    expect(recovery.deadlineAt).toBe(
      new Date(Date.parse(live.turnStartedAt) + ARENA_ROOM_TURN_TIMEOUT_MS).toISOString()
    );
    expect(recovery.timedOut).toBe(false);
  });

  it("times out after the clock runs out", () => {
    const recovery = arenaRoomTurnRecovery({
      ...live,
      nowMs: Date.parse(live.turnStartedAt) + ARENA_ROOM_TURN_TIMEOUT_MS,
    });
    expect(recovery.timedOut).toBe(true);
  });

  it("lets the athlete up take No Score and the host skip someone else", () => {
    expect(arenaRoomTurnRecovery({ ...live, isYouUp: true }).canTakeNoScore).toBe(true);
    expect(arenaRoomTurnRecovery({ ...live, isYouUp: true }).canHostSkip).toBe(false);
    expect(arenaRoomTurnRecovery({ ...live, isHost: true }).canHostSkip).toBe(true);
    expect(arenaRoomTurnRecovery(live).canTakeNoScore).toBe(false);
    expect(arenaRoomTurnRecovery(live).canHostSkip).toBe(false);
  });

  it("offers nothing on finished, lobby, or already-closed turns", () => {
    for (const state of [
      { ...live, roomStatus: "complete" as const },
      { ...live, roomStatus: "lobby" as const },
      { ...live, currentTurnClosed: true },
      { ...live, hasCurrentTurn: false },
    ]) {
      const recovery = arenaRoomTurnRecovery({ ...state, isHost: true, isYouUp: true });
      expect(recovery).toEqual({ deadlineAt: null, timedOut: false, canTakeNoScore: false, canHostSkip: false });
    }
  });

  it("moves past a No Score athlete without freezing the room or going backwards", () => {
    const members = [
      { athleteId: "a", seedOrder: 1 },
      { athleteId: "b", seedOrder: 2 },
      { athleteId: "c", seedOrder: 3 },
    ];
    expect(nextArenaRoomTurn({ members, scoredAthleteIds: new Set(["a"]) })).toBe("b");
    expect(nextArenaRoomTurn({ members, scoredAthleteIds: new Set(["a", "b"]) })).toBe("c");
    expect(nextArenaRoomTurn({ members, scoredAthleteIds: new Set(["a", "b", "c"]) })).toBeNull();
  });

  it("labels a closed turn as No score, never as a fabricated result", () => {
    expect(
      arenaMemberTurnCopy({ isUp: false, hasScore: false, isComplete: false, isNext: false, hasNoScoreOutcome: true })
    ).toBe("NO SCORE");
    expect(
      arenaMemberTurnCopy({ isUp: false, hasScore: true, isComplete: true, isNext: false, hasNoScoreOutcome: false })
    ).toBe("IN");
    expect(arenaMemberTurnCopy({ isUp: false, hasScore: false, isComplete: true, isNext: false })).toBe("DNF");
  });

  it("retries a failed attempt as a new attempt and offers No Score only in rooms", () => {
    const room = arenaFailedAttemptView({ gameSlug: "just-lift", roomId: "r1", message: "x" });
    expect(room.retryHref).toBe("/app/arena/room/r1");
    expect(room.canTakeNoScore).toBe(true);
    const solo = arenaFailedAttemptView({ gameSlug: "just-lift", roomId: null, message: "x" });
    expect(solo.retryHref).toBe("/app/arena/games/just-lift");
    expect(solo.canTakeNoScore).toBe(false);
    expect(JSON.stringify(room)).not.toMatch(/score":\s*\d/);
  });

  it("hides Next athlete on finished rooms and never offers recovery controls after the final", () => {
    const actions = readSrc("src/app/app/arena-party-actions.ts");
    expect(actions).toContain("nextLabel: next && !isComplete");
    expect(actions).toContain('reason: "turn_timeout"');
    const screen = readSrc("src/components/arena/arena-room-screen.tsx");
    expect(screen).toContain("Take No Score");
    expect(screen).toContain("Skip turn · No score");
  });
});

describe("shared back link", () => {
  it("keeps a 44px touch target at every breakpoint", () => {
    const nav = readSrc("src/components/nav/athlete-nav.tsx");
    expect(nav).toContain("min-h-11 min-w-11");
    expect(nav).not.toContain("max-sm:min-h-[2.75rem]");
  });
});
