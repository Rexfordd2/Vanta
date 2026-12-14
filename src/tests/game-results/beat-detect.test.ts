import { describe, expect, it } from "vitest";
import { detectBeatGrid, detectOnsets, fitBeatGrid, isBeatGrid } from "@/lib/audio/beat-detect";

const RATE = 16000;

/** A seeded noise source so the tests are repeatable. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

function clickTrack(opts: { bpm: number; startMs: number; durationMs: number; noise?: number; tone?: boolean; jitterMs?: number; seed?: number }) {
  const r = rng(opts.seed ?? 7);
  const n = Math.round((opts.durationMs / 1000) * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (r() * 2 - 1) * (opts.noise ?? 0.002);
    if (opts.tone) out[i]! += 0.05 * Math.sin((2 * Math.PI * 220 * i) / RATE) * (0.8 + 0.2 * Math.sin((2 * Math.PI * 0.7 * i) / RATE));
  }
  const beats: number[] = [];
  const interval = 60000 / opts.bpm;
  for (let t = opts.startMs; t < opts.durationMs - 50; t += interval) {
    const tj = t + (opts.jitterMs ? (r() * 2 - 1) * opts.jitterMs : 0);
    beats.push(tj);
    const s0 = Math.round((tj / 1000) * RATE);
    for (let k = 0; k < RATE * 0.015 && s0 + k < n; k++) out[s0 + k]! += (r() * 2 - 1) * 0.6 * Math.exp(-k / (RATE * 0.003));
  }
  return { samples: out, beats };
}

function nearest(t: number, xs: number[]) {
  return xs.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
}

describe("beat detection from a clip's sound", () => {
  it("finds a metronome's beats at the game's tempo, on time", () => {
    const { samples, beats } = clickTrack({ bpm: 60, startMs: 400, durationMs: 12000 });
    const grid = detectBeatGrid(samples, RATE, { targetBpm: 60 });
    expect(isBeatGrid(grid)).toBe(true);
    if (!isBeatGrid(grid)) return;
    expect(Math.abs(grid.bpm - 60)).toBeLessThan(0.5);
    expect(grid.timestampsMs.length).toBeGreaterThanOrEqual(10);
    for (const t of grid.timestampsMs) expect(Math.abs(t - nearest(t, beats))).toBeLessThan(8);
    expect(grid.residualMs).toBeLessThan(5);
  });

  it("accepts a tempo a few percent off the target and shifts beats onto the video clock", () => {
    const { samples, beats } = clickTrack({ bpm: 62, startMs: 250, durationMs: 12000 });
    const grid = detectBeatGrid(samples, RATE, { targetBpm: 60, offsetMs: 40 });
    expect(isBeatGrid(grid)).toBe(true);
    if (!isBeatGrid(grid)) return;
    expect(Math.abs(grid.bpm - 62)).toBeLessThan(0.6);
    for (const t of grid.timestampsMs) expect(Math.abs(t - 40 - nearest(t - 40, beats))).toBeLessThan(8);
  });

  it("holds the beat under a sustained tone and small timing jitter", () => {
    const { samples, beats } = clickTrack({ bpm: 54, startMs: 600, durationMs: 15000, tone: true, jitterMs: 6, seed: 3 });
    const grid = detectBeatGrid(samples, RATE, { targetBpm: 54 });
    expect(isBeatGrid(grid)).toBe(true);
    if (!isBeatGrid(grid)) return;
    for (const t of grid.timestampsMs) expect(Math.abs(t - nearest(t, beats))).toBeLessThan(15);
  });

  it("reports why no beat was found", () => {
    const quiet = new Float32Array(RATE * 10);
    expect(detectBeatGrid(quiet, RATE, { targetBpm: 60 })).toMatchObject({ reason: "no_onsets" });
    const { samples } = clickTrack({ bpm: 60, startMs: 400, durationMs: 12000 });
    expect(detectBeatGrid(samples, RATE, { targetBpm: null })).toMatchObject({ reason: "no_target_bpm" });
    expect(detectBeatGrid(samples.subarray(0, RATE * 2), RATE, { targetBpm: 60 })).toMatchObject({ reason: "too_short" });
  });

  it("finds no steady beat in random claps", () => {
    const r = rng(11);
    const n = RATE * 12;
    const out = new Float32Array(n);
    for (let c = 0; c < 14; c++) {
      const s0 = Math.floor(r() * (n - RATE * 0.02));
      for (let k = 0; k < RATE * 0.015; k++) out[s0 + k]! += (r() * 2 - 1) * 0.6 * Math.exp(-k / (RATE * 0.003));
    }
    const grid = detectBeatGrid(out, RATE, { targetBpm: 60 });
    expect(isBeatGrid(grid)).toBe(false);
  });

  it("times each onset to where the sound starts rising", () => {
    const { samples, beats } = clickTrack({ bpm: 60, startMs: 400, durationMs: 6000 });
    const onsets = detectOnsets(samples, RATE);
    expect(onsets.length).toBeGreaterThanOrEqual(beats.length);
    for (const b of beats) expect(Math.abs(nearest(b, onsets.map((o) => o.tMs)) - b)).toBeLessThan(6);
    expect(isBeatGrid(fitBeatGrid(onsets, 6000, { targetBpm: 60 }))).toBe(true);
  });
});
