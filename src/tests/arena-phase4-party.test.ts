import { describe, expect, it } from "vitest";
import type { ArenaCanonicalAttempt, ArenaMatchContext } from "@/lib/arena/game-adapter";
import { getArenaGameAdapter } from "@/lib/arena/game-adapter";
import { isArenaPartyGame } from "@/lib/arena/game-definition";
import {
  canJoinArenaRoom,
  canStartArenaRoom,
  finishScoreAttack,
  nextArenaRoomTurn,
  persistScoreAttackResults,
} from "@/lib/arena/party";
import { acceptCanonicalArenaAttempt } from "@/lib/arena/score-acceptance";
import { ARENA_RULES_VERSION, ARENA_SCORING_VERSION } from "@/lib/arena/types";
import { parseSafeReturnPath } from "@/lib/trust/safe-redirect";

const lockedRules = {
  gameSlug: "react",
  path: "quick",
  optionId: "react-standard",
  exerciseType: "reaction",
  comparableKey: "react|rounds:5",
};

const match: ArenaMatchContext = {
  gameSlug: "react",
  matchType: "group",
  status: "active",
  scoringVersion: ARENA_SCORING_VERSION,
  rulesVersion: ARENA_RULES_VERSION,
  rulesSnapshot: lockedRules,
};

function reactAttempt(
  athleteId: string,
  score: number,
  id: string
): ArenaCanonicalAttempt {
  return {
    id,
    athleteId,
    challengeSlug: "react",
    exerciseType: "reaction",
    targetBpm: 0,
    rhythmScore: null,
    tempoAccuracy: null,
    movementScore: score,
    velocityAvgMps: null,
    source: "heuristic",
    confidence: 1,
    repAnalysisId: null,
    rawOutput: {
      arena: {
        gameSlug: "react",
        rankingScore: score,
        scoringVersion: ARENA_SCORING_VERSION,
      },
    },
  };
}

describe("arena phase 4 four-athlete Score Attack proof", () => {
  it("hosts a React Score Attack, locks rules, and ranks four trusted scores", () => {
    expect(isArenaPartyGame("react")).toBe(true);
    expect(getArenaGameAdapter("react")?.supportsParty).toBe(true);
    expect(canJoinArenaRoom({ status: "lobby", format: "score_attack", memberCount: 1 })).toBe(
      true
    );
    expect(canStartArenaRoom({ format: "score_attack", memberCount: 4 })).toBe(true);
    expect(canJoinArenaRoom({ status: "live", format: "score_attack", memberCount: 4 })).toBe(
      false
    );

    const joinOrder = ["rex", "alex", "jordan", "malik"] as const;
    const members = joinOrder.map((athleteId, index) => ({
      athleteId,
      seedOrder: index + 1,
    }));
    expect(nextArenaRoomTurn({ members, scoredAthleteIds: new Set() })).toBe("rex");

    const trustedScores = [718, 640, 774, 681];
    const accepted = joinOrder.map((athleteId, index) =>
      acceptCanonicalArenaAttempt({
        athleteId,
        match,
        attempt: reactAttempt(athleteId, trustedScores[index]!, `att-${athleteId}`),
        clientScore: 9999,
      })
    );

    expect(accepted.every((row) => row.ok)).toBe(true);
    const scores = accepted.map((row) => (row.ok ? row.result.score : null));
    expect(scores).toEqual(trustedScores);
    expect(scores).not.toContain(9999);

    const foreign = acceptCanonicalArenaAttempt({
      athleteId: "rex",
      match,
      attempt: reactAttempt("jordan", 774, "att-jordan"),
      clientScore: 9999,
    });
    expect(foreign).toEqual({ ok: false, reason: "attempt_not_owned" });

    const finished = finishScoreAttack(scores);
    expect(finished.status).toBe("complete");
    expect(finished.ranking.map((row) => row.score)).toEqual([774, 718, 681, 640]);
    expect(finished.ranking[0]?.rank).toBe(1);

    const original = persistScoreAttackResults({
      members: joinOrder.map((athleteId, index) => ({
        athleteId,
        score: scores[index] ?? null,
      })),
    });
    const replay = persistScoreAttackResults({
      members: joinOrder.map((athleteId) => ({ athleteId, score: null })),
    });
    expect(original.ranking[0]?.score).toBe(774);
    expect(replay.ranking.every((row) => row.score == null)).toBe(true);
  });

  it("returns logged-out players to the same party path after login", () => {
    expect(parseSafeReturnPath("/party/K7M4Q")).toBe("/party/K7M4Q");
    expect(parseSafeReturnPath("/party/ABCD2345")).toBe("/party/ABCD2345");
  });
});
