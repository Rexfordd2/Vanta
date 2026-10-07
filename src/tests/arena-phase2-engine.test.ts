import { describe, expect, it } from "vitest";
import { getArenaGameAdapter } from "@/lib/arena/game-adapter";
import type { ArenaCanonicalAttempt, ArenaMatchContext } from "@/lib/arena/game-adapter";
import {
  cancelEngineMatch,
  createEngineAsyncDuel,
  createEngineSoloMatch,
  engineDuelOutcome,
  redeemEngineInvite,
  submitEngineAttempt,
  transitionEngineMatch,
} from "@/lib/arena/match-engine";
import { resolveArenaMeasurementClass } from "@/lib/arena/measurement-class";
import {
  acceptCanonicalArenaAttempt,
  clientScoreIsAuthoritative,
} from "@/lib/arena/score-acceptance";
import { ARENA_RULES_VERSION, ARENA_SCORING_VERSION } from "@/lib/arena/types";

function attempt(
  overrides: Partial<ArenaCanonicalAttempt> &
    Pick<ArenaCanonicalAttempt, "athleteId" | "id">
): ArenaCanonicalAttempt {
  return {
    challengeSlug: "just-lift-squat",
    exerciseType: "squat",
    targetBpm: 60,
    rhythmScore: 80,
    tempoAccuracy: 79,
    movementScore: 82,
    velocityAvgMps: null,
    source: "pose",
    confidence: 0.91,
    repAnalysisId: "rep-1",
    rawOutput: {
      arena: {
        gameSlug: "just-lift",
        path: "quick",
        objective: "technique",
        loadClass: "bodyweight",
        exerciseType: "squat",
        comparableKey: "placeholder",
        scoringVersion: ARENA_SCORING_VERSION,
      },
    },
    ...overrides,
  };
}

function justLiftMatch(
  overrides: Partial<ArenaMatchContext> = {}
): ArenaMatchContext {
  return {
    gameSlug: "just-lift",
    matchType: "solo",
    status: "active",
    scoringVersion: ARENA_SCORING_VERSION,
    rulesVersion: ARENA_RULES_VERSION,
    rulesSnapshot: {
      exerciseType: "squat",
      objective: "technique",
      loadClass: "bodyweight",
    },
    ...overrides,
  };
}

describe("arena game adapter", () => {
  it("does not hardcode Just Lift scoring inside the generic registry lookup", () => {
    const justLift = getArenaGameAdapter("just-lift");
    const perfectRep = getArenaGameAdapter("perfect-rep");
    expect(justLift?.slug).toBe("just-lift");
    expect(perfectRep?.slug).toBe("perfect-rep");
    expect(justLift?.higherIsBetter).toBe(true);
    expect(perfectRep?.higherIsBetter).toBe(true);
  });

  it("never maps pose to camera_verified", () => {
    expect(resolveArenaMeasurementClass({ source: "pose" })).toBe("camera_estimated");
    const adapter = getArenaGameAdapter("just-lift")!;
    expect(
      adapter.measurementClass(
        attempt({ id: "a", athleteId: "u" }),
        justLiftMatch()
      )
    ).toBe("camera_estimated");
  });

  it("does not treat different movements as comparable", () => {
    const adapter = getArenaGameAdapter("just-lift")!;
    const squat = adapter.comparableKeyParts(
      attempt({ id: "a", athleteId: "u", exerciseType: "squat" }),
      justLiftMatch({ rulesSnapshot: { exerciseType: "squat", objective: "technique", loadClass: "bodyweight" } })
    );
    const push = adapter.comparableKeyParts(
      attempt({ id: "b", athleteId: "u", exerciseType: "push_up" }),
      justLiftMatch({ rulesSnapshot: { exerciseType: "push_up", objective: "technique", loadClass: "bodyweight" } })
    );
    expect(squat.movement).not.toBe(push.movement);
  });
});

describe("arena score acceptance", () => {
  it("ignores a forged client score and uses the canonical attempt", () => {
    expect(clientScoreIsAuthoritative()).toBe(false);
    const accepted = acceptCanonicalArenaAttempt({
      athleteId: "athlete-a",
      match: justLiftMatch(),
      attempt: attempt({ id: "att-1", athleteId: "athlete-a", movementScore: 82 }),
      clientScore: 9999,
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.result.score).toBe(82);
    expect(accepted.result.measurementClass).toBe("camera_estimated");
    expect(accepted.result.attemptSource).toBe("pose");
    expect(accepted.result.challengeAttemptId).toBe("att-1");
  });

  it("rejects another athlete's attempt", () => {
    const accepted = acceptCanonicalArenaAttempt({
      athleteId: "athlete-a",
      match: justLiftMatch(),
      attempt: attempt({ id: "att-b", athleteId: "athlete-b" }),
    });
    expect(accepted).toEqual({ ok: false, reason: "attempt_not_owned" });
  });

  it("rejects a missing attempt", () => {
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match: justLiftMatch(),
        attempt: null,
      })
    ).toEqual({ ok: false, reason: "attempt_required" });
  });

  it("rejects a demo attempt in production competition", () => {
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match: justLiftMatch(),
        attempt: attempt({ id: "demo", athleteId: "athlete-a", source: "demo", movementScore: 99 }),
      })
    ).toEqual({ ok: false, reason: "demo_not_competitive" });
  });

  it("does not promote unavailable analysis into a competitive score", () => {
    const accepted = acceptCanonicalArenaAttempt({
      athleteId: "athlete-a",
      match: justLiftMatch(),
      attempt: attempt({
        id: "miss",
        athleteId: "athlete-a",
        source: "unavailable",
        movementScore: 99,
        rhythmScore: 99,
      }),
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.result.score).toBeNull();
    expect(accepted.result.measurementClass).toBe("unavailable");
    expect(accepted.result.leaderboardEligible).toBe(false);
  });

  it("rejects a wrong-game attempt", () => {
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match: justLiftMatch(),
        attempt: attempt({
          id: "pr",
          athleteId: "athlete-a",
          challengeSlug: "perfect-rep-landing",
          rawOutput: { arena: { gameSlug: "perfect-rep" } },
        }),
      })
    ).toEqual({ ok: false, reason: "incompatible_game" });
  });

  it("rejects incompatible movement rules", () => {
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match: justLiftMatch({
          rulesSnapshot: { exerciseType: "squat", objective: "technique", loadClass: "bodyweight" },
        }),
        attempt: attempt({ id: "att", athleteId: "athlete-a", exerciseType: "push_up" }),
      })
    ).toEqual({ ok: false, reason: "incompatible_rules" });
  });

  it("rejects a stale scoring version on the canonical attempt", () => {
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match: justLiftMatch(),
        attempt: attempt({
          id: "old",
          athleteId: "athlete-a",
          rawOutput: {
            arena: {
              gameSlug: "just-lift",
              path: "quick",
              objective: "technique",
              loadClass: "bodyweight",
              exerciseType: "squat",
              comparableKey: "x",
              scoringVersion: "arena-scoring-v0",
            },
          },
        }),
      })
    ).toEqual({ ok: false, reason: "stale_scoring_version" });
  });

  it("rejects submissions after cancel or complete", () => {
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match: justLiftMatch({ status: "cancelled" }),
        attempt: attempt({ id: "att", athleteId: "athlete-a" }),
      })
    ).toEqual({ ok: false, reason: "match_not_accepting" });
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match: justLiftMatch({ status: "complete" }),
        attempt: attempt({ id: "att", athleteId: "athlete-a" }),
      })
    ).toEqual({ ok: false, reason: "match_not_accepting" });
  });
});

describe("arena solo match engine", () => {
  it("creates, activates, accepts a canonical attempt, and completes", () => {
    const match = createEngineSoloMatch({
      athleteId: "athlete-a",
      gameSlug: "just-lift",
      rulesSnapshot: { exerciseType: "squat", objective: "technique", loadClass: "bodyweight" },
    });
    expect(match.context.status).toBe("active");
    expect(match.players).toHaveLength(1);

    const submitted = submitEngineAttempt(match, {
      athleteId: "athlete-a",
      attempt: attempt({ id: "att-1", athleteId: "athlete-a", movementScore: 82 }),
      clientScore: 9999,
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) return;
    expect(submitted.result.score).toBe(82);
    expect(submitted.result.attemptSource).toBe("pose");
    expect(match.context.status).toBe("complete");
    expect(match.players[0]?.result?.score).toBe(82);
  });

  it("rejects a duplicate submission", () => {
    const match = createEngineSoloMatch({
      athleteId: "athlete-a",
      gameSlug: "just-lift",
      rulesSnapshot: { exerciseType: "squat", objective: "technique", loadClass: "bodyweight" },
    });
    const first = submitEngineAttempt(match, {
      athleteId: "athlete-a",
      attempt: attempt({ id: "att-1", athleteId: "athlete-a" }),
    });
    expect(first.ok).toBe(true);
    const second = submitEngineAttempt(match, {
      athleteId: "athlete-a",
      attempt: attempt({ id: "att-2", athleteId: "athlete-a" }),
    });
    expect(second).toEqual({ ok: false, reason: "duplicate" });
  });

  it("rejects submissions after cancellation", () => {
    const match = createEngineSoloMatch({
      athleteId: "athlete-a",
      gameSlug: "just-lift",
      rulesSnapshot: { exerciseType: "squat", objective: "technique", loadClass: "bodyweight" },
    });
    cancelEngineMatch(match);
    expect(
      submitEngineAttempt(match, {
        athleteId: "athlete-a",
        attempt: attempt({ id: "att-1", athleteId: "athlete-a" }),
      })
    ).toEqual({ ok: false, reason: "match_not_accepting" });
  });
});

describe("arena async duel engine", () => {
  const rules = { exerciseType: "squat", objective: "technique", loadClass: "bodyweight" };
  const token = "a".repeat(64);
  const later = Date.parse("2026-09-22T00:00:00.000Z");

  it("resolves winner regardless of completion order", () => {
    const aFirst = createEngineAsyncDuel({
      challengerId: "athlete-a",
      gameSlug: "just-lift",
      tokenHash: token,
      expiresAtMs: later,
      rulesSnapshot: rules,
    });
    expect(redeemEngineInvite(aFirst, { viewerId: "athlete-b", tokenHash: token, nowMs: later - 1 })).toBe("ok");
    expect(
      submitEngineAttempt(aFirst, {
        athleteId: "athlete-a",
        attempt: attempt({ id: "a1", athleteId: "athlete-a", movementScore: 90 }),
      }).ok
    ).toBe(true);
    expect(
      submitEngineAttempt(aFirst, {
        athleteId: "athlete-b",
        attempt: attempt({
          id: "b1",
          athleteId: "athlete-b",
          movementScore: 70,
          rawOutput: {
            arena: {
              gameSlug: "just-lift",
              path: "quick",
              objective: "technique",
              loadClass: "bodyweight",
              exerciseType: "squat",
              comparableKey: "x",
              scoringVersion: ARENA_SCORING_VERSION,
            },
          },
        }),
      }).ok
    ).toBe(true);
    expect(aFirst.context.status).toBe("complete");
    expect(engineDuelOutcome(aFirst, "athlete-a")).toBe("win");
    expect(engineDuelOutcome(aFirst, "athlete-b")).toBe("loss");

    const bFirst = createEngineAsyncDuel({
      challengerId: "athlete-a",
      gameSlug: "just-lift",
      tokenHash: token,
      expiresAtMs: later,
      rulesSnapshot: rules,
    });
    expect(redeemEngineInvite(bFirst, { viewerId: "athlete-b", tokenHash: token, nowMs: later - 1 })).toBe("ok");
    expect(
      submitEngineAttempt(bFirst, {
        athleteId: "athlete-b",
        attempt: attempt({
          id: "b2",
          athleteId: "athlete-b",
          movementScore: 70,
          rawOutput: {
            arena: {
              gameSlug: "just-lift",
              path: "quick",
              objective: "technique",
              loadClass: "bodyweight",
              exerciseType: "squat",
              comparableKey: "x",
              scoringVersion: ARENA_SCORING_VERSION,
            },
          },
        }),
      }).ok
    ).toBe(true);
    expect(
      submitEngineAttempt(bFirst, {
        athleteId: "athlete-a",
        attempt: attempt({ id: "a2", athleteId: "athlete-a", movementScore: 90 }),
      }).ok
    ).toBe(true);
    expect(engineDuelOutcome(bFirst, "athlete-a")).toBe("win");
    expect(engineDuelOutcome(bFirst, "athlete-b")).toBe("loss");
  });

  it("resolves a tie without hidden tie-breakers", () => {
    const match = createEngineAsyncDuel({
      challengerId: "athlete-a",
      gameSlug: "just-lift",
      tokenHash: token,
      expiresAtMs: later,
      rulesSnapshot: rules,
    });
    redeemEngineInvite(match, { viewerId: "athlete-b", tokenHash: token, nowMs: later - 1 });
    submitEngineAttempt(match, {
      athleteId: "athlete-a",
      attempt: attempt({ id: "a1", athleteId: "athlete-a", movementScore: 80 }),
    });
    submitEngineAttempt(match, {
      athleteId: "athlete-b",
      attempt: attempt({
        id: "b1",
        athleteId: "athlete-b",
        movementScore: 80,
        rawOutput: {
          arena: {
            gameSlug: "just-lift",
            path: "quick",
            objective: "technique",
            loadClass: "bodyweight",
            exerciseType: "squat",
            comparableKey: "x",
            scoringVersion: ARENA_SCORING_VERSION,
          },
        },
      }),
    });
    expect(engineDuelOutcome(match, "athlete-a")).toBe("tie");
    expect(engineDuelOutcome(match, "athlete-b")).toBe("tie");
  });

  it("covers invite attack cases", () => {
    const match = createEngineAsyncDuel({
      challengerId: "athlete-a",
      gameSlug: "just-lift",
      tokenHash: token,
      expiresAtMs: later,
      rulesSnapshot: rules,
    });
    expect(redeemEngineInvite(match, { viewerId: "athlete-b", tokenHash: "ffff", nowMs: later - 1 })).toBe("invalid");
    expect(redeemEngineInvite(match, { viewerId: "athlete-a", tokenHash: token, nowMs: later - 1 })).toBe("self");
    expect(redeemEngineInvite(match, { viewerId: "athlete-b", tokenHash: token, nowMs: later + 1 })).toBe("expired");

    const live = createEngineAsyncDuel({
      challengerId: "athlete-a",
      gameSlug: "just-lift",
      tokenHash: token,
      expiresAtMs: later,
      rulesSnapshot: rules,
    });
    expect(redeemEngineInvite(live, { viewerId: "athlete-b", tokenHash: token, nowMs: later - 1 })).toBe("ok");
    expect(redeemEngineInvite(live, { viewerId: "athlete-b", tokenHash: token, nowMs: later - 1 })).toBe("already_redeemed");
    expect(redeemEngineInvite(live, { viewerId: "athlete-c", tokenHash: token, nowMs: later - 1 })).toBe("replay");

    const revoked = createEngineAsyncDuel({
      challengerId: "athlete-a",
      gameSlug: "just-lift",
      tokenHash: token,
      expiresAtMs: later,
      rulesSnapshot: rules,
    });
    revoked.invite!.status = "revoked";
    expect(redeemEngineInvite(revoked, { viewerId: "athlete-b", tokenHash: token, nowMs: later - 1 })).toBe("revoked");

    const closed = createEngineAsyncDuel({
      challengerId: "athlete-a",
      gameSlug: "just-lift",
      tokenHash: token,
      expiresAtMs: later,
      rulesSnapshot: rules,
    });
    transitionEngineMatch(closed, "active");
    cancelEngineMatch(closed);
    expect(redeemEngineInvite(closed, { viewerId: "athlete-b", tokenHash: token, nowMs: later - 1 })).toBe("closed");
  });
});
