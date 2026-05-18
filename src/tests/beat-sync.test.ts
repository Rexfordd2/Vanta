import { describe, expect, it } from "vitest";
import {
  aggregateBeatSyncAccuracy,
  computeBeatSyncSnapshot,
  effectiveBeatIntervalMs,
  inferBeatSyncStartFromFirstRep,
  subdivisionsPerBeatFromMetronomeLabel,
  timingAccuracyScoreForMovementMarker,
  type BeatTempoRelation,
} from "@/lib/game/beat-sync";

const BPMS_TO_TEST = [60, 90, 120, 140, 180] as const;

describe("effectiveBeatIntervalMs across BPM and felt tempo relation", () => {
  it.each(BPMS_TO_TEST)("normal tempo at BPM %s", (bpm) => {
    expect(effectiveBeatIntervalMs(bpm, "normal")).toBeCloseTo(60000 / bpm, 1);
  });

  it("half-time doubles pulse length", () => {
    expect(effectiveBeatIntervalMs(120, "half_time")).toBeCloseTo(1000, 1);
    expect(effectiveBeatIntervalMs(120, "normal")).toBeCloseTo(500, 1);
  });

  it("double-time halves pulse length", () => {
    expect(effectiveBeatIntervalMs(120, "double_time")).toBeCloseTo(250, 1);
  });
});

describe("computeBeatSyncSnapshot", () => {
  it.each(BPMS_TO_TEST)("subdivision_interval_ms divides beat_interval_ms (%s BPM)", (bpm) => {
    const beat = effectiveBeatIntervalMs(bpm, "normal");
    const start = 1_710_000_000_000;
    const snap = computeBeatSyncSnapshot(
      {
        bpm,
        startTimestampMs: start,
        movementType: "concentric",
        subdivisionsPerBeat: 4,
      },
      start + beat * 0.2
    );
    expect(snap.beat_interval_ms).toBeCloseTo(beat, 1);
    expect(snap.subdivision_interval_ms).toBeCloseTo(beat / 4, 1);
    expect(snap.phase_window_end).toBeGreaterThan(snap.phase_window_start);
    expect(snap.next_beat_timestamp).toBeGreaterThan(start + beat * 0.2);
    expect(snap.timing_accuracy_score).toBeGreaterThanOrEqual(0);
    expect(snap.timing_accuracy_score).toBeLessThanOrEqual(100);
  });
});

describe("timing accuracy for early / on-beat / late markers", () => {
  const baseCfg = (
    opts: Partial<{
      startTimestampMs: number;
      tempoRelation: BeatTempoRelation;
    }>
  ) => ({
    bpm: 120,
    startTimestampMs: 1_000_000,
    movementType: "concentric" as const,
    ...opts,
  });

  it("rewards markers near concentric centroid at 120 BPM", () => {
    const beatLen = effectiveBeatIntervalMs(120, "normal");
    const start = inferBeatSyncStartFromFirstRep(1500, "concentric", beatLen);
    const tOn = start + beatLen * 0.21;
    expect(timingAccuracyScoreForMovementMarker(tOn, baseCfg({ startTimestampMs: start }))).toBeGreaterThanOrEqual(
      92
    );
  });

  it("movement phase selects different windows — late-eccentric taps favor eccentric scorer", () => {
    const bpm = 120;
    const beatLen = effectiveBeatIntervalMs(bpm, "normal");
    const origin = inferBeatSyncStartFromFirstRep(6_100_040, "full_rep", beatLen);
    const taps = [origin + beatLen * 0.82, origin + beatLen + beatLen * 0.82];
    const concentric = aggregateBeatSyncAccuracy(taps, {
      bpm,
      startTimestampMs: origin,
      movementType: "concentric",
    });
    const eccentric = aggregateBeatSyncAccuracy(taps, {
      bpm,
      startTimestampMs: origin,
      movementType: "eccentric",
    });
    expect(eccentric).toBeGreaterThan(concentric + 20);
  });

  it("plyometric rep markers early vs on-contact differ materially at 90 BPM", () => {
    const bpm = 90;
    const beatLen = effectiveBeatIntervalMs(bpm, "normal");
    const start = inferBeatSyncStartFromFirstRep(12_345_678, "plyometric", beatLen);
    const onTs = start + beatLen + beatLen * 0.05;
    const earlyTs = onTs - beatLen * 0.12;
    const onScore = aggregateBeatSyncAccuracy([onTs, onTs + beatLen], {
      bpm,
      startTimestampMs: start,
      movementType: "plyometric",
    });
    const earlyScore = aggregateBeatSyncAccuracy([earlyTs, earlyTs + beatLen], {
      bpm,
      startTimestampMs: start,
      movementType: "plyometric",
    });
    expect(earlyScore).toBeLessThan(onScore - 10);
  });

  it("positive calibration offset shifts grading as if pulses arrive later", () => {
    const bpm = 60;
    const beatLen = effectiveBeatIntervalMs(bpm, "normal");
    const start = inferBeatSyncStartFromFirstRep(50_001, "isometric", beatLen);
    const t = start + beatLen * 0.5;
    const withoutOff = aggregateBeatSyncAccuracy([t, t + beatLen], {
      bpm,
      startTimestampMs: start,
      movementType: "isometric",
    });
    const withOff = aggregateBeatSyncAccuracy([t, t + beatLen], {
      bpm,
      startTimestampMs: start,
      movementType: "isometric",
      offsetMs: Math.round(beatLen * 0.2),
    });
    expect(withoutOff).not.toBe(withOff);
  });
});

describe("subdivisionsPerBeatFromMetronomeLabel", () => {
  it("maps metronome grid labels", () => {
    expect(subdivisionsPerBeatFromMetronomeLabel("1/8")).toBe(8);
    expect(subdivisionsPerBeatFromMetronomeLabel("1/4")).toBe(4);
    expect(subdivisionsPerBeatFromMetronomeLabel("oops")).toBe(1);
  });
});
