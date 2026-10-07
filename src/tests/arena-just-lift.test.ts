import { describe, expect, it } from "vitest";
import {
  JUST_LIFT_SAFETY_COPY,
  buildJustLiftArenaMeta,
  buildJustLiftComparableKey,
  collectJustLiftMetrics,
  findPreviousJustLiftBest,
  improvementJustLiftMetric,
  isCrediblyScoredVelocity,
  justLiftPersonalBestStatus,
  justLiftShareText,
  listJustLiftArenaMovements,
  listJustLiftPersonalRecords,
  pickJustLiftObjectiveScore,
  strongestJustLiftMetric,
} from "@/lib/arena/just-lift";

describe("just lift comparable keys", () => {
  it("does not compare different movements, objectives, loads, or BPM", () => {
    const base = {
      exerciseType: "squat",
      objective: "rhythm" as const,
      loadClass: "bodyweight" as const,
      measurementClass: "camera_estimated" as const,
      targetBpm: 60,
    };
    const squatRhythm = buildJustLiftComparableKey(base);
    expect(squatRhythm).not.toBe(
      buildJustLiftComparableKey({ ...base, exerciseType: "push_up" })
    );
    expect(squatRhythm).not.toBe(
      buildJustLiftComparableKey({ ...base, objective: "technique" })
    );
    expect(squatRhythm).not.toBe(
      buildJustLiftComparableKey({ ...base, loadClass: "working" })
    );
    expect(squatRhythm).not.toBe(
      buildJustLiftComparableKey({ ...base, targetBpm: 50 })
    );
    expect(squatRhythm).not.toBe(
      buildJustLiftComparableKey({ ...base, measurementClass: "manual" })
    );
  });

  it("does not put BPM on non-rhythm keys", () => {
    const technique60 = buildJustLiftComparableKey({
      exerciseType: "squat",
      objective: "technique",
      loadClass: "bodyweight",
      measurementClass: "camera_estimated",
      targetBpm: 60,
    });
    const technique80 = buildJustLiftComparableKey({
      exerciseType: "squat",
      objective: "technique",
      loadClass: "bodyweight",
      measurementClass: "camera_estimated",
      targetBpm: 80,
    });
    expect(technique60).toBe(technique80);
    expect(technique60).not.toContain("bpm=");
  });
});

describe("just lift scoring objectives", () => {
  it("never treats heuristic or missing velocity as a score", () => {
    expect(
      isCrediblyScoredVelocity({
        source: "heuristic",
        velocityAvgMps: 1.2,
        velocityScore: 88,
      })
    ).toBe(false);
    expect(
      pickJustLiftObjectiveScore({
        objective: "velocity",
        rhythmScore: 90,
        tempoAccuracy: 90,
        formScore: 80,
        movementScore: 80,
        consistencyScore: 70,
        velocityScore: 88,
        velocityAvgMps: 1.2,
        source: "heuristic",
      })
    ).toBeNull();
    expect(
      pickJustLiftObjectiveScore({
        objective: "velocity",
        rhythmScore: 90,
        tempoAccuracy: 90,
        formScore: 80,
        movementScore: 80,
        consistencyScore: 70,
        velocityScore: null,
        velocityAvgMps: null,
        source: "pose",
      })
    ).toBeNull();
  });

  it("uses only the chosen credible metric", () => {
    const input = {
      rhythmScore: 91,
      tempoAccuracy: 88,
      formScore: 70,
      movementScore: 72,
      consistencyScore: 64,
      velocityScore: 55,
      velocityAvgMps: 1.1,
      source: "pose" as const,
    };
    expect(pickJustLiftObjectiveScore({ ...input, objective: "rhythm" })).toBe(91);
    expect(pickJustLiftObjectiveScore({ ...input, objective: "technique" })).toBe(70);
    expect(pickJustLiftObjectiveScore({ ...input, objective: "consistency" })).toBe(64);
    expect(pickJustLiftObjectiveScore({ ...input, objective: "velocity" })).toBe(55);
  });

  it("does not invent a 0 when the objective is missing", () => {
    expect(
      pickJustLiftObjectiveScore({
        objective: "consistency",
        rhythmScore: 80,
        tempoAccuracy: 80,
        formScore: 70,
        movementScore: 70,
        consistencyScore: null,
        velocityScore: null,
        velocityAvgMps: null,
        source: "pose",
      })
    ).toBeNull();
  });
});

describe("just lift personal records", () => {
  it("tracks a PR only inside the same comparable key", () => {
    const squatMeta = buildJustLiftArenaMeta({
      path: "quick",
      objective: "rhythm",
      loadClass: "bodyweight",
      exerciseType: "squat",
      targetBpm: 60,
    });
    const pushMeta = buildJustLiftArenaMeta({
      path: "quick",
      objective: "rhythm",
      loadClass: "bodyweight",
      exerciseType: "push_up",
      targetBpm: 58,
    });
    const records = listJustLiftPersonalRecords([
      {
        id: "s1",
        challengeName: "Squat",
        exerciseType: "squat",
        targetBpm: 60,
        rhythmScore: 80,
        movementScore: 70,
        source: "pose",
        rawOutput: { arena: squatMeta },
      },
      {
        id: "s2",
        challengeName: "Squat",
        exerciseType: "squat",
        targetBpm: 60,
        rhythmScore: 88,
        movementScore: 70,
        source: "pose",
        rawOutput: { arena: squatMeta },
      },
      {
        id: "p1",
        challengeName: "Push-up",
        exerciseType: "push_up",
        targetBpm: 58,
        rhythmScore: 99,
        movementScore: 70,
        source: "pose",
        rawOutput: { arena: pushMeta },
      },
    ]);
    const squat = records.find((row) => row.exerciseType === "squat");
    const push = records.find((row) => row.exerciseType === "push_up");
    expect(squat?.score).toBe(88);
    expect(squat?.attemptId).toBe("s2");
    expect(push?.score).toBe(99);
    expect(
      findPreviousJustLiftBest({
        attempts: [
          {
            id: "s1",
            challengeName: "Squat",
            exerciseType: "squat",
            targetBpm: 60,
            rhythmScore: 80,
            movementScore: 70,
            source: "pose",
            rawOutput: { arena: squatMeta },
          },
          {
            id: "s2",
            challengeName: "Squat",
            exerciseType: "squat",
            targetBpm: 60,
            rhythmScore: 88,
            movementScore: 70,
            source: "pose",
            rawOutput: { arena: squatMeta },
          },
        ],
        comparableKey: squatMeta.comparableKey,
        excludeAttemptId: "s2",
      })?.score
    ).toBe(80);
  });

  it("counts a prior Just Lift rhythm score toward a PR when the rule set matches", () => {
    const arenaMeta = buildJustLiftArenaMeta({
      path: "quick",
      objective: "rhythm",
      loadClass: "bodyweight",
      exerciseType: "squat",
      targetBpm: 60,
      measurementClass: "camera_estimated",
    });
    expect(
      findPreviousJustLiftBest({
        attempts: [
          {
            id: "legacy-1",
            challengeSlug: "just-lift:just-lift-squat-tempo-control",
            challengeName: "Squat Tempo Control",
            exerciseType: "squat",
            targetBpm: 60,
            rhythmScore: 77,
            movementScore: 70,
            source: "pose",
            rawOutput: { schema: "training_game_attempt_v1" },
          },
        ],
        comparableKey: arenaMeta.comparableKey,
        excludeAttemptId: "arena-1",
      })?.score
    ).toBe(77);
  });

  it("labels first scores and new PRs without fabricating percentiles", () => {
    expect(justLiftPersonalBestStatus({ score: 70, previousBest: null })).toBe("first");
    expect(justLiftPersonalBestStatus({ score: 80, previousBest: 70 })).toBe("new_pr");
    expect(justLiftPersonalBestStatus({ score: null, previousBest: 70 })).toBe("unscored");
    expect(
      justLiftShareText({
        challengeName: "Squat Tempo Control",
        score: 82,
        prStatus: "new_pr",
        measurementLabel: "Phone camera estimate",
        objectiveLabel: "Rhythm",
      })
    ).toContain("NEW PERSONAL BEST");
    expect(
      justLiftShareText({
        challengeName: "Squat Tempo Control",
        score: 82,
        prStatus: "new_pr",
        measurementLabel: "Phone camera estimate",
        objectiveLabel: "Rhythm",
      })
    ).not.toMatch(/percentile/i);
  });
});

describe("just lift result highlights", () => {
  it("picks one strongest metric and a different improvement metric when possible", () => {
    const metrics = collectJustLiftMetrics({
      rhythmScore: 90,
      tempoAccuracy: 88,
      formScore: 60,
      movementScore: 60,
      consistencyScore: 70,
      velocityScore: null,
      velocityAvgMps: null,
      source: "pose",
    });
    const strongest = strongestJustLiftMetric(metrics);
    const improve = improvementJustLiftMetric(metrics, strongest);
    expect(strongest?.id).toBe("rhythm");
    expect(improve?.id).toBe("technique");
  });
});

describe("just lift safety and catalog reuse", () => {
  it("centers repeatable movement, not a 1RM contest", () => {
    expect(JUST_LIFT_SAFETY_COPY.toLowerCase()).toContain("not a max-out");
    expect(JUST_LIFT_SAFETY_COPY.toLowerCase()).not.toContain("1rm");
    expect(listJustLiftArenaMovements().length).toBeGreaterThanOrEqual(4);
    expect(
      listJustLiftArenaMovements().every((row) => row.challenge.modeId === "just-lift")
    ).toBe(true);
  });
});
