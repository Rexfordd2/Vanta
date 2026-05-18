import { describe, expect, it } from "vitest";
import { computeRhythmScore } from "@/lib/game/rhythm-scoring";

describe("computeRhythmScore", () => {
  it("scores rhythm from explicit rep durations", () => {
    const result = computeRhythmScore({
      targetBpm: 120,
      repDurationsMs: [500, 520, 480],
      movementScore: 80,
      confidence: 0.9,
      source: "pose",
    });

    expect(result.targetRepDurationMs).toBe(500);
    expect(result.detectedRepCount).toBe(3);
    expect(result.avgRepDurationMs).toBe(500);
    expect(result.timingMissMs).toBe(0);
    expect(result.tempoAccuracy).toBe(100);
    expect(result.justLiftScore).toBe(94);
    expect(result.rhythmScore).toBe(94);
    expect(result.source).toBe("pose");
    expect(result.confidence).toBe(0.9);
    expect(result.warning).toBeNull();
  });

  it("falls back to timestamp deltas when durations are absent", () => {
    const result = computeRhythmScore({
      targetBpm: 120,
      repTimestampsMs: [0, 530, 1040, 1600],
      beatSync: null,
    });

    expect(result.detectedRepCount).toBe(4);
    expect(result.avgRepDurationMs).toBeCloseTo(533.3, 1);
    expect(result.timingMissMs).toBeCloseTo(33.3, 1);
    expect(result.tempoAccuracy).toBeCloseTo(93.3, 1);
    expect(result.rhythmScore).toBeCloseTo(93.3, 1);
    expect(result.source).toBe("heuristic");
    expect(result.warning).toContain("Heuristic timing estimate");
  });

  it("returns unavailable when timing data is missing", () => {
    const result = computeRhythmScore({
      targetBpm: 115,
      repTimestampsMs: [1000],
      movementScore: 90,
      source: "velocity",
    });

    expect(result.rhythmScore).toBeNull();
    expect(result.tempoAccuracy).toBeNull();
    expect(result.justLiftScore).toBeNull();
    expect(result.avgRepDurationMs).toBeNull();
    expect(result.timingMissMs).toBeNull();
    expect(result.source).toBe("velocity");
    expect(result.warning).toContain("rhythm score is hidden");
  });

  it("marks demo source clearly", () => {
    const result = computeRhythmScore({
      targetBpm: 100,
      repDurationsMs: [620, 600, 610],
      source: "demo",
    });

    expect(result.source).toBe("demo");
    expect(result.rhythmScore).not.toBeNull();
    expect(result.warning).toContain("Demo rhythm estimate");
  });

  it("uses default confidence by source when confidence is omitted", () => {
    const velocity = computeRhythmScore({
      targetBpm: 110,
      repDurationsMs: [545, 560],
      source: "velocity",
    });

    const unavailable = computeRhythmScore({
      targetBpm: 110,
      source: "unavailable",
    });

    expect(velocity.confidence).toBe(0.78);
    expect(unavailable.confidence).toBe(0);
  });
});
