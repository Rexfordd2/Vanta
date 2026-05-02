import { describe, expect, it } from "vitest";
import {
  buildPersonalLeaderboard,
  getChallengeReplayBreakdown,
  type ChallengeAttemptSummary,
} from "@/lib/game/personal-leaderboard";

const metronomeAttempts: ChallengeAttemptSummary[] = [
  {
    challengeSlug: "metronome-free",
    challengeName: "Metronome Free Lift",
    exerciseType: "custom_other",
    rhythmScore: 74,
    tempoAccuracy: 76,
    movementScore: null,
    source: "heuristic",
    confidence: 0.6,
    createdAt: "2026-05-01T10:00:00.000Z",
  },
  {
    challengeSlug: "metronome-free",
    challengeName: "Metronome Free Lift",
    exerciseType: "custom_other",
    rhythmScore: 88,
    tempoAccuracy: 91,
    movementScore: null,
    source: "heuristic",
    confidence: 0.6,
    createdAt: "2026-05-02T10:00:00.000Z",
  },
];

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

describe("metronome-free leaderboard and replay", () => {
  it("groups metronome-free attempts and keeps best score", () => {
    const leaderboard = buildPersonalLeaderboard(metronomeAttempts);
    expect(leaderboard).toHaveLength(1);
    expect(leaderboard[0].challengeSlug).toBe("metronome-free");
    expect(leaderboard[0].bestRhythmScore).toBe(88);
    expect(leaderboard[0].attemptCount).toBe(2);
  });

  it("returns latest/previous replay for metronome-free", () => {
    const replay = getChallengeReplayBreakdown(metronomeAttempts, "metronome-free");
    expect(replay).not.toBeNull();
    expect(replay?.latest.rhythmScore).toBe(88);
    expect(replay?.previous?.rhythmScore).toBe(74);
    expect(replay?.rhythmDelta).toBe(14);
  });

  it("metronome-free appears alongside standard challenges in a mixed leaderboard", () => {
    const mixed = buildPersonalLeaderboard([...attempts, ...metronomeAttempts]);
    const slugs = mixed.map((e) => e.challengeSlug);
    expect(slugs).toContain("metronome-free");
    expect(slugs).toContain("tempo-squat");
    expect(mixed).toHaveLength(3);
  });
});

