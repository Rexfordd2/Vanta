import { describe, expect, it } from "vitest";
import { buildReplayBreakdown } from "@/lib/game/replay-breakdown";

describe("buildReplayBreakdown", () => {
  it("builds a complete replay breakdown with deltas", () => {
    const result = buildReplayBreakdown({
      latest: {
        challengeSlug: "tempo-squat",
        challengeName: "Tempo Squat",
        targetBpm: 60,
        rhythmScore: 82,
        tempoAccuracy: 84,
        movementScore: 78,
        fatigueDropPercent: 8,
        source: "velocity",
        confidence: 0.8,
        createdAt: "2026-04-11T10:00:00.000Z",
        rawOutput: {
          rhythm: {
            detectedRepCount: 6,
            avgRepDurationMs: 980,
            timingMissMs: 20,
          },
        },
      },
      previous: {
        challengeSlug: "tempo-squat",
        challengeName: "Tempo Squat",
        targetBpm: 60,
        rhythmScore: 75,
        tempoAccuracy: 80,
        movementScore: 72,
        fatigueDropPercent: null,
        source: "heuristic",
        confidence: 0.6,
        createdAt: "2026-04-10T10:00:00.000Z",
      },
      topCue: "Stay stacked and own the descent.",
    });

    expect(result).not.toBeNull();
    expect(result?.detectedRepCount).toBe(6);
    expect(result?.avgRepDurationMs).toBe(980);
    expect(result?.timingMissMs).toBe(20);
    expect(result?.rhythmDelta).toBe(7);
    expect(result?.tempoDelta).toBe(4);
    expect(result?.movementDelta).toBe(6);
    expect(result?.topCue).toContain("Stay stacked");
    expect(result?.warning).toBeNull();
  });

  it("handles missing timing fields and no previous attempt", () => {
    const result = buildReplayBreakdown({
      latest: {
        challengeSlug: "jump-timing",
        challengeName: "Jump Timing",
        targetBpm: 70,
        rhythmScore: null,
        tempoAccuracy: null,
        movementScore: null,
        fatigueDropPercent: null,
        source: "unavailable",
        confidence: 0,
        createdAt: "2026-04-11T10:00:00.000Z",
      },
    });

    expect(result).not.toBeNull();
    expect(result?.detectedRepCount).toBeNull();
    expect(result?.rhythmDelta).toBeNull();
    expect(result?.warning).toContain("unavailable");
  });

  it("builds replay breakdown for metronome-free attempt with metronomeSettings in rawOutput", () => {
    const result = buildReplayBreakdown({
      latest: {
        challengeSlug: "metronome-free",
        challengeName: "Metronome Free Lift",
        targetBpm: 80,
        rhythmScore: 88,
        tempoAccuracy: 91,
        movementScore: null,
        fatigueDropPercent: null,
        source: "heuristic",
        confidence: 0.6,
        createdAt: "2026-05-02T10:00:00.000Z",
        rawOutput: {
          metronomeSettings: {
            bpm: 80,
            subdivision: "1/1",
            beatsPerRep: 1,
            movementPhase: "full_rep",
          },
          rhythm: {
            detectedRepCount: 8,
            avgRepDurationMs: 730,
            timingMissMs: 20,
          },
        },
      },
      previous: {
        challengeSlug: "metronome-free",
        challengeName: "Metronome Free Lift",
        targetBpm: 80,
        rhythmScore: 74,
        tempoAccuracy: 76,
        movementScore: null,
        fatigueDropPercent: null,
        source: "heuristic",
        confidence: 0.6,
        createdAt: "2026-05-01T10:00:00.000Z",
      },
    });

    expect(result).not.toBeNull();
    expect(result?.detectedRepCount).toBe(8);
    expect(result?.avgRepDurationMs).toBe(730);
    expect(result?.timingMissMs).toBe(20);
    expect(result?.rhythmDelta).toBe(14);
    expect(result?.tempoDelta).toBe(15);
  });

  it("surfaces heuristic/demo warnings", () => {
    const heuristic = buildReplayBreakdown({
      latest: {
        challengeSlug: "push-up-rhythm",
        challengeName: "Push-Up Rhythm",
        targetBpm: 50,
        rhythmScore: 70,
        tempoAccuracy: 74,
        movementScore: 69,
        fatigueDropPercent: null,
        source: "heuristic",
        confidence: 0.61,
        createdAt: "2026-04-11T10:00:00.000Z",
      },
    });
    const demo = buildReplayBreakdown({
      latest: {
        challengeSlug: "lunge-control",
        challengeName: "Lunge Control",
        targetBpm: 50,
        rhythmScore: 68,
        tempoAccuracy: 70,
        movementScore: 66,
        fatigueDropPercent: null,
        source: "demo",
        confidence: 0.45,
        createdAt: "2026-04-11T10:00:00.000Z",
      },
    });

    expect(heuristic?.warning).toContain("Heuristic");
    expect(demo?.warning).toContain("Demo");
  });
});

