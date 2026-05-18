import { describe, expect, it } from "vitest";
import {
  buildBeatGrid,
  getBeatIndex,
  getRepIndex,
  isOnBeat,
  sanitizeBeatsPerRep,
  sanitizeMetronomeBpm,
  sanitizeMovementPhase,
  sanitizeSubdivision,
} from "@/lib/game/metronome";
import { computeRhythmScore } from "@/lib/game/rhythm-scoring";
import { normalizeChallengeAttempt } from "@/lib/game/challenge-attempts";

// ─── sanitizeMetronomeBpm ────────────────────────────────────────────────────

describe("sanitizeMetronomeBpm", () => {
  it("returns the value unchanged when within valid range", () => {
    expect(sanitizeMetronomeBpm(60)).toBe(60);
    expect(sanitizeMetronomeBpm(120)).toBe(120);
    expect(sanitizeMetronomeBpm(200)).toBe(200);
  });

  it("clamps positive-but-below-20 values to 20", () => {
    expect(sanitizeMetronomeBpm(1)).toBe(20);
    expect(sanitizeMetronomeBpm(10)).toBe(20);
    expect(sanitizeMetronomeBpm(19)).toBe(20);
  });

  it("falls back to 60 for zero and negative values (matches challenge-attempts sanitizeBpm)", () => {
    expect(sanitizeMetronomeBpm(0)).toBe(60);
    expect(sanitizeMetronomeBpm(-10)).toBe(60);
  });

  it("clamps to 240 at the upper bound", () => {
    expect(sanitizeMetronomeBpm(300)).toBe(240);
    expect(sanitizeMetronomeBpm(1000)).toBe(240);
  });

  it("falls back to 60 for non-finite and non-numeric input", () => {
    expect(sanitizeMetronomeBpm(NaN)).toBe(60);
    expect(sanitizeMetronomeBpm(Infinity)).toBe(60);
    expect(sanitizeMetronomeBpm(-Infinity)).toBe(60);
    expect(sanitizeMetronomeBpm("bad" as unknown as number)).toBe(60);
  });

  it("preserves one decimal place", () => {
    expect(sanitizeMetronomeBpm(60.3456)).toBe(60.3);
  });
});

// ─── sanitizeBeatsPerRep ─────────────────────────────────────────────────────

describe("sanitizeBeatsPerRep", () => {
  it("accepts valid values 1 through 16", () => {
    expect(sanitizeBeatsPerRep(1)).toBe(1);
    expect(sanitizeBeatsPerRep(4)).toBe(4);
    expect(sanitizeBeatsPerRep(16)).toBe(16);
  });

  it("clamps below 1 to 1", () => {
    expect(sanitizeBeatsPerRep(0)).toBe(1);
    expect(sanitizeBeatsPerRep(-3)).toBe(1);
  });

  it("clamps above 16 to 16", () => {
    expect(sanitizeBeatsPerRep(20)).toBe(16);
  });

  it("rounds fractional inputs", () => {
    expect(sanitizeBeatsPerRep(2.7)).toBe(3);
    expect(sanitizeBeatsPerRep(1.1)).toBe(1);
  });

  it("falls back to 1 for non-numeric input", () => {
    expect(sanitizeBeatsPerRep("bad" as unknown as number)).toBe(1);
    expect(sanitizeBeatsPerRep(NaN)).toBe(1);
  });
});

// ─── sanitizeSubdivision ─────────────────────────────────────────────────────

describe("sanitizeSubdivision", () => {
  it("accepts valid subdivision strings", () => {
    expect(sanitizeSubdivision("1/1")).toBe("1/1");
    expect(sanitizeSubdivision("1/2")).toBe("1/2");
    expect(sanitizeSubdivision("1/4")).toBe("1/4");
    expect(sanitizeSubdivision("1/8")).toBe("1/8");
  });

  it("falls back to 1/1 for unknown values", () => {
    expect(sanitizeSubdivision("bad")).toBe("1/1");
    expect(sanitizeSubdivision(undefined)).toBe("1/1");
    expect(sanitizeSubdivision(null)).toBe("1/1");
  });
});

// ─── sanitizeMovementPhase ───────────────────────────────────────────────────

describe("sanitizeMovementPhase", () => {
  it("accepts valid movement phase strings", () => {
    expect(sanitizeMovementPhase("full_rep")).toBe("full_rep");
    expect(sanitizeMovementPhase("eccentric")).toBe("eccentric");
    expect(sanitizeMovementPhase("concentric")).toBe("concentric");
    expect(sanitizeMovementPhase("isometric")).toBe("isometric");
    expect(sanitizeMovementPhase("plyometric")).toBe("plyometric");
  });

  it("falls back to full_rep for unknown values", () => {
    expect(sanitizeMovementPhase("unknown")).toBe("full_rep");
    expect(sanitizeMovementPhase(null)).toBe("full_rep");
  });
});

// ─── buildBeatGrid ───────────────────────────────────────────────────────────

describe("buildBeatGrid", () => {
  it("computes correct intervals for 60 BPM with 1/1 subdivision", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    expect(grid.bpm).toBe(60);
    expect(grid.beatIntervalMs).toBe(1000);
    expect(grid.subdivisionIntervalMs).toBe(1000);
    expect(grid.beatsPerRep).toBe(1);
    expect(grid.targetRepDurationMs).toBe(1000);
  });

  it("computes correct intervals for 120 BPM with 1/1 subdivision", () => {
    const grid = buildBeatGrid({
      bpm: 120,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    expect(grid.bpm).toBe(120);
    expect(grid.beatIntervalMs).toBe(500);
    expect(grid.subdivisionIntervalMs).toBe(500);
    expect(grid.targetRepDurationMs).toBe(500);
  });

  it("halves the subdivision interval for 1/2", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/2",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    expect(grid.beatIntervalMs).toBe(1000);
    expect(grid.subdivisionIntervalMs).toBe(500);
    expect(grid.targetRepDurationMs).toBe(1000);
  });

  it("quarters the subdivision interval for 1/4", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/4",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    expect(grid.beatIntervalMs).toBe(1000);
    expect(grid.subdivisionIntervalMs).toBe(250);
    expect(grid.targetRepDurationMs).toBe(1000);
  });

  it("scales targetRepDurationMs by beatsPerRep", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/1",
      beatsPerRep: 4,
      movementPhase: "full_rep",
    });

    expect(grid.targetRepDurationMs).toBe(4000);
    expect(grid.beatsPerRep).toBe(4);
  });

  it("aligns with computeRhythmScore targetRepDurationMs semantics at 120 BPM beatsPerRep 1", () => {
    // computeRhythmScore uses 60000 / targetBpm for targetRepDurationMs
    // buildBeatGrid with beatsPerRep=1 must produce the same value
    const grid = buildBeatGrid({
      bpm: 120,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });
    const expectedRepDurationMs = 60000 / 120;
    expect(grid.targetRepDurationMs).toBe(expectedRepDurationMs);
  });

  it("sanitizes invalid BPM inside buildBeatGrid", () => {
    const grid = buildBeatGrid({
      bpm: 0,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    expect(grid.bpm).toBe(60);
    expect(grid.beatIntervalMs).toBe(1000);
  });

  it("sanitizes invalid beatsPerRep inside buildBeatGrid", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/1",
      beatsPerRep: 0,
      movementPhase: "full_rep",
    });

    expect(grid.beatsPerRep).toBe(1);
    expect(grid.targetRepDurationMs).toBe(1000);
  });
});

// ─── getBeatIndex ─────────────────────────────────────────────────────────────

describe("getBeatIndex", () => {
  const grid = buildBeatGrid({
    bpm: 60,
    subdivision: "1/1",
    beatsPerRep: 1,
    movementPhase: "full_rep",
  });

  it("returns 0 at elapsed 0 ms", () => {
    expect(getBeatIndex(0, grid)).toBe(0);
  });

  it("advances on each 1000 ms beat at 60 BPM", () => {
    expect(getBeatIndex(999, grid)).toBe(0);
    expect(getBeatIndex(1000, grid)).toBe(1);
    expect(getBeatIndex(1999, grid)).toBe(1);
    expect(getBeatIndex(2000, grid)).toBe(2);
  });

  it("advances faster with subdivision 1/4", () => {
    const gridQ = buildBeatGrid({
      bpm: 60,
      subdivision: "1/4",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    expect(getBeatIndex(0, gridQ)).toBe(0);
    expect(getBeatIndex(249, gridQ)).toBe(0);
    expect(getBeatIndex(250, gridQ)).toBe(1);
    expect(getBeatIndex(500, gridQ)).toBe(2);
    expect(getBeatIndex(750, gridQ)).toBe(3);
    expect(getBeatIndex(1000, gridQ)).toBe(4);
  });

  it("returns 0 for negative elapsed time", () => {
    expect(getBeatIndex(-100, grid)).toBe(0);
  });
});

// ─── getRepIndex ─────────────────────────────────────────────────────────────

describe("getRepIndex", () => {
  it("advances every 2000 ms for 60 BPM with beatsPerRep=2", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/1",
      beatsPerRep: 2,
      movementPhase: "full_rep",
    });

    expect(getRepIndex(0, grid)).toBe(0);
    expect(getRepIndex(1999, grid)).toBe(0);
    expect(getRepIndex(2000, grid)).toBe(1);
    expect(getRepIndex(3999, grid)).toBe(1);
    expect(getRepIndex(4000, grid)).toBe(2);
  });

  it("advances every beat for beatsPerRep=1", () => {
    const grid = buildBeatGrid({
      bpm: 120,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    expect(getRepIndex(0, grid)).toBe(0);
    expect(getRepIndex(499, grid)).toBe(0);
    expect(getRepIndex(500, grid)).toBe(1);
    expect(getRepIndex(1000, grid)).toBe(2);
  });
});

// ─── isOnBeat ─────────────────────────────────────────────────────────────────

describe("isOnBeat", () => {
  const grid = buildBeatGrid({
    bpm: 60,
    subdivision: "1/1",
    beatsPerRep: 1,
    movementPhase: "full_rep",
  });

  it("returns true at exact beat boundaries", () => {
    expect(isOnBeat(0, grid)).toBe(true);
    expect(isOnBeat(1000, grid)).toBe(true);
    expect(isOnBeat(2000, grid)).toBe(true);
  });

  it("returns true within default 30 ms tolerance window", () => {
    expect(isOnBeat(15, grid)).toBe(true);
    expect(isOnBeat(985, grid)).toBe(true);
    expect(isOnBeat(1015, grid)).toBe(true);
  });

  it("returns false outside the tolerance window", () => {
    expect(isOnBeat(31, grid)).toBe(false);
    expect(isOnBeat(500, grid)).toBe(false);
    expect(isOnBeat(969, grid)).toBe(false);
  });

  it("respects a custom tolerance", () => {
    expect(isOnBeat(50, grid, 50)).toBe(true);
    expect(isOnBeat(51, grid, 50)).toBe(false);
  });
});

// ─── Score timing against beat grid ──────────────────────────────────────────
//
// Validates that using buildBeatGrid.targetRepDurationMs as the reference
// and computeRhythmScore together produce consistent scoring. These are the
// combined primitives the metronome UI wires up for "score attempt".

describe("score timing against beat grid", () => {
  it("produces 100% tempo accuracy when rep timestamps exactly match the beat grid", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    // Six reps at exactly 1000 ms apart — perfectly on the beat grid
    const timestamps = [0, 1000, 2000, 3000, 4000, 5000];
    const result = computeRhythmScore({
      targetBpm: grid.bpm,
      repTimestampsMs: timestamps,
      source: "heuristic",
      confidence: 0.6,
    });

    expect(result.targetBpm).toBe(60);
    expect(result.targetRepDurationMs).toBe(grid.targetRepDurationMs);
    expect(result.tempoAccuracy).toBe(100);
    expect(result.timingMissMs).toBe(0);
    expect(result.justLiftScore).not.toBeNull();
  });

  it("degrades score proportionally when rep timing drifts from beat grid", () => {
    const grid = buildBeatGrid({
      bpm: 60,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    // Reps averaging 1100 ms — 100 ms off from 1000 ms target → 10% miss
    const timestamps = [0, 1100, 2200, 3300, 4400];
    const result = computeRhythmScore({
      targetBpm: grid.bpm,
      repTimestampsMs: timestamps,
      source: "heuristic",
      confidence: 0.6,
      beatSync: null,
    });

    expect(result.targetRepDurationMs).toBe(1000);
    expect(result.tempoAccuracy).toBeCloseTo(90, 0);
    expect(result.timingMissMs).toBeCloseTo(100, 0);
    expect(result.justLiftScore).not.toBeNull();
    expect(result.justLiftScore as number).toBeLessThan(100);
  });

  it("hides score when fewer than two rep timestamps are provided", () => {
    const grid = buildBeatGrid({
      bpm: 80,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });

    const result = computeRhythmScore({
      targetBpm: grid.bpm,
      repTimestampsMs: [5000],
      source: "heuristic",
      confidence: 0.6,
    });

    expect(result.justLiftScore).toBeNull();
    expect(result.rhythmScore).toBeNull();
    expect(result.tempoAccuracy).toBeNull();
    expect(result.warning).toBeTruthy();
  });

  it("targetRepDurationMs from buildBeatGrid matches computeRhythmScore at same BPM with beatsPerRep=1", () => {
    const bpms = [40, 50, 60, 70, 80, 100, 120, 140, 160];
    for (const bpm of bpms) {
      const grid = buildBeatGrid({
        bpm,
        subdivision: "1/1",
        beatsPerRep: 1,
        movementPhase: "full_rep",
      });
      const rhythmResult = computeRhythmScore({
        targetBpm: bpm,
        repDurationsMs: [grid.targetRepDurationMs],
        source: "heuristic",
        confidence: 0.6,
      });
      expect(rhythmResult.targetRepDurationMs).toBeCloseTo(
        grid.targetRepDurationMs,
        1
      );
    }
  });

  it("correctly scores different effective BPMs from the same rep data", () => {
    const repTimestamps = [0, 1000, 2000, 3000];

    const at60 = computeRhythmScore({
      targetBpm: 60,
      repTimestampsMs: repTimestamps,
      source: "heuristic",
      confidence: 0.6,
      beatSync: null,
    });

    const at120 = computeRhythmScore({
      targetBpm: 120,
      repTimestampsMs: repTimestamps,
      source: "heuristic",
      confidence: 0.6,
      beatSync: null,
    });

    // At 60 BPM target rep duration = 1000 ms → perfect match
    expect(at60.tempoAccuracy).toBe(100);
    // At 120 BPM target rep duration = 500 ms → reps are 2x too slow → big miss
    expect(at120.tempoAccuracy as number).toBeLessThan(50);
  });
});

// ─── computeRhythmScore BPM range enforcement ────────────────────────────────
//
// Validates that computeRhythmScore applies the same 20–240 BPM clamp as the
// metronome and challenge-attempts sanitizers. Out-of-range BPM values must
// not produce scoring artifacts based on extreme target durations.

describe("computeRhythmScore BPM range enforcement", () => {
  it("clamps targetBpm below 20 to 20 and scores against the 20 BPM grid", () => {
    const result = computeRhythmScore({
      targetBpm: 1,
      repDurationsMs: [3000],
      source: "heuristic",
      confidence: 0.6,
    });
    expect(result.targetBpm).toBe(20);
    expect(result.targetRepDurationMs).toBe(60000 / 20);
  });

  it("clamps targetBpm above 240 to 240 and scores against the 240 BPM grid", () => {
    const result = computeRhythmScore({
      targetBpm: 9999,
      repDurationsMs: [250],
      source: "heuristic",
      confidence: 0.6,
    });
    expect(result.targetBpm).toBe(240);
    expect(result.targetRepDurationMs).toBe(60000 / 240);
  });

  it("falls back to 60 for non-positive and non-finite BPM", () => {
    for (const bad of [0, -10, NaN, Infinity, -Infinity]) {
      const result = computeRhythmScore({
        targetBpm: bad,
        repDurationsMs: [1000],
        source: "heuristic",
        confidence: 0.6,
      });
      expect(result.targetBpm).toBe(60);
    }
  });

  it("passes through valid BPM within range unchanged", () => {
    const result = computeRhythmScore({
      targetBpm: 80,
      repDurationsMs: [750],
      source: "heuristic",
      confidence: 0.6,
    });
    expect(result.targetBpm).toBe(80);
  });
});

// ─── Custom metronome challenge attempt normalization ─────────────────────────
//
// Validates that attempts submitted from the metronome (using the custom slug
// "metronome-free" and exercise type "custom_other") normalize correctly
// through normalizeChallengeAttempt. The normalization layer is the same code
// path used by the server action, so these tests verify integration readiness.

describe("custom metronome challenge attempt normalization", () => {
  it("normalizes a full metronome attempt payload", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "ath-metro-1",
      repAnalysisId: null,
      challengeSlug: "metronome-free",
      challengeName: "Metronome",
      exerciseType: "custom_other",
      targetBpm: 80,
      rhythmScore: 91.5,
      tempoAccuracy: 93.2,
      movementScore: null,
      velocityAvgMps: null,
      fatigueDropPercent: null,
      source: "heuristic",
      confidence: 0.6,
      rawOutput: {
        rhythm: { targetBpm: 80 },
        metronomeSettings: { bpm: 80, subdivision: "1/1" },
        scoreModel: "Metronome",
      },
    });

    expect(normalized.challengeSlug).toBe("metronome-free");
    expect(normalized.challengeName).toBe("Metronome");
    expect(normalized.exerciseType).toBe("custom_other");
    expect(normalized.targetBpm).toBe(80);
    expect(normalized.rhythmScore).toBe(91.5);
    expect(normalized.tempoAccuracy).toBe(93.2);
    expect(normalized.movementScore).toBeNull();
    expect(normalized.velocityAvgMps).toBeNull();
    expect(normalized.fatigueDropPercent).toBeNull();
    expect(normalized.repAnalysisId).toBeNull();
    expect(normalized.source).toBe("heuristic");
    expect(normalized.confidence).toBe(0.6);
    expect(normalized.rawOutput).toMatchObject({ scoreModel: "Metronome" });
  });

  it("clamps BPM to valid range on a metronome attempt", () => {
    const tooBig = normalizeChallengeAttempt({
      athleteId: "ath-metro-2",
      challengeSlug: "metronome-free",
      challengeName: "Metronome",
      exerciseType: "custom_other",
      targetBpm: 9999,
      rhythmScore: 70,
      tempoAccuracy: 70,
      source: "heuristic",
      confidence: 0.6,
    });
    expect(tooBig.targetBpm).toBe(240);

    const tooSmall = normalizeChallengeAttempt({
      athleteId: "ath-metro-3",
      challengeSlug: "metronome-free",
      challengeName: "Metronome",
      exerciseType: "custom_other",
      targetBpm: 0,
      rhythmScore: 70,
      tempoAccuracy: 70,
      source: "heuristic",
      confidence: 0.6,
    });
    expect(tooSmall.targetBpm).toBe(60);
  });

  it("sets rawOutput.metronomeSettings when present in payload", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "ath-metro-4",
      challengeSlug: "metronome-free",
      challengeName: "Metronome",
      exerciseType: "custom_other",
      targetBpm: 100,
      rhythmScore: 85,
      tempoAccuracy: 88,
      source: "heuristic",
      confidence: 0.6,
      rawOutput: {
        metronomeSettings: {
          bpm: 100,
          subdivision: "1/2",
          beatsPerRep: 2,
          movementPhase: "eccentric",
        },
      },
    });

    expect(normalized.rawOutput).toMatchObject({
      metronomeSettings: {
        bpm: 100,
        subdivision: "1/2",
        beatsPerRep: 2,
        movementPhase: "eccentric",
      },
    });
  });

  it("clamps rhythm score to 0–100 range", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "ath-metro-5",
      challengeSlug: "metronome-free",
      challengeName: "Metronome",
      exerciseType: "custom_other",
      targetBpm: 60,
      rhythmScore: 150,
      tempoAccuracy: -5,
      source: "heuristic",
      confidence: 1.5,
    });

    expect(normalized.rhythmScore).toBe(100);
    expect(normalized.tempoAccuracy).toBe(0);
    expect(normalized.confidence).toBe(1);
  });

  it("preserves null scores when timing is unavailable", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "ath-metro-6",
      challengeSlug: "metronome-free",
      challengeName: "Metronome",
      exerciseType: "custom_other",
      targetBpm: 60,
      rhythmScore: null,
      tempoAccuracy: null,
      source: "unavailable",
      confidence: 0,
    });

    expect(normalized.rhythmScore).toBeNull();
    expect(normalized.tempoAccuracy).toBeNull();
    expect(normalized.source).toBe("unavailable");
    expect(normalized.confidence).toBe(0);
  });
});
