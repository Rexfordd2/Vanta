import { describe, expect, it } from "vitest";
import {
  buildPersonalLeaderboard,
  getChallengeReplayBreakdown,
  type ChallengeAttemptSummary,
} from "@/lib/game/personal-leaderboard";

const attempts: ChallengeAttemptSummary[] = [
  {
    challengeSlug: "tempo-squat",
    challengeName: "Tempo Squat",
    exerciseType: "squat",
    rhythmScore: 70,
    tempoAccuracy: 74,
    movementScore: 62,
    source: "heuristic",
    confidence: 0.6,
    createdAt: "2026-04-20T10:00:00.000Z",
  },
  {
    challengeSlug: "tempo-squat",
    challengeName: "Tempo Squat",
    exerciseType: "squat",
    rhythmScore: 82,
    tempoAccuracy: 85,
    movementScore: 78,
    source: "velocity",
    confidence: 0.77,
    createdAt: "2026-04-21T10:00:00.000Z",
  },
  {
    challengeSlug: "jump-timing",
    challengeName: "Jump Timing",
    exerciseType: "jump",
    rhythmScore: 79,
    tempoAccuracy: 80,
    movementScore: 75,
    source: "pose",
    confidence: 0.82,
    createdAt: "2026-04-22T10:00:00.000Z",
  },
];

describe("buildPersonalLeaderboard", () => {
  it("groups attempts by challenge and keeps best score", () => {
    const leaderboard = buildPersonalLeaderboard(attempts);
    expect(leaderboard).toHaveLength(2);
    expect(leaderboard[0].challengeSlug).toBe("tempo-squat");
    expect(leaderboard[0].bestRhythmScore).toBe(82);
    expect(leaderboard[0].attemptCount).toBe(2);
  });
});

describe("getChallengeReplayBreakdown", () => {
  it("returns latest/previous comparison for a challenge", () => {
    const replay = getChallengeReplayBreakdown(attempts, "tempo-squat");
    expect(replay).not.toBeNull();
    expect(replay?.latest.rhythmScore).toBe(82);
    expect(replay?.previous?.rhythmScore).toBe(70);
    expect(replay?.rhythmDelta).toBe(12);
  });

  it("returns null when challenge has no attempts", () => {
    expect(getChallengeReplayBreakdown(attempts, "deadlift-tempo")).toBeNull();
  });
});

