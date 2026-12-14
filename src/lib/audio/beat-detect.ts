/**
 * Beat times from a recording's own soundtrack (Vanta V2, game results).
 *
 * Rhythm can only be checked against beats on the video's clock. Instead of trusting a
 * nominal BPM or a separately saved timeline, this reads the metronome or music that the
 * phone recorded with the clip, so anyone re-running it on the same video gets the same
 * beats. Pure and deterministic: samples in, beat grid out.
 *
 * Method: a short-window energy onset detector (5 ms hops), then a fixed-tempo grid near
 * the game's target BPM fitted to those onsets. Beats are the fitted grid, kept only over
 * the stretch the onsets actually cover. Without enough matching onsets it returns no beats,
 * and rhythm is reported as unavailable rather than guessed.
 */

export const BEAT_DETECT_VERSION = "vanta.beats.v1.0" as const;

export interface BeatGrid {
  version: typeof BEAT_DETECT_VERSION;
  /** Beat times on the recording's clock, ms. */
  timestampsMs: number[];
  intervalMs: number;
  bpm: number;
  /** Onsets that sat on the grid ÷ grid beats over the covered stretch. */
  matchedShare: number;
  matchedOnsets: number;
  /** RMS distance of matched onsets from the fitted grid, ms. */
  residualMs: number;
}

export type BeatGridFailure =
  | { reason: "no_target_bpm"; detail: string }
  | { reason: "too_short"; detail: string }
  | { reason: "no_onsets"; detail: string }
  | { reason: "no_steady_beat"; detail: string };

export interface BeatDetectOptions {
  targetBpm: number | null | undefined;
  /** Search the tempo this far either side of the target (0.06 = ±6%). */
  tempoTolerance?: number;
  /** An onset within this distance of a grid beat counts as on the grid. */
  matchWindowMs?: number;
  minBeats?: number;
  minMatchedShare?: number;
}

const HOP_MS = 5;

export interface Onset {
  tMs: number;
  strength: number;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/** Sharp rises in short-window energy, timed to the sample where each rise starts. */
export function detectOnsets(samples: Float32Array, sampleRate: number): Onset[] {
  const hop = Math.max(1, Math.round((sampleRate * HOP_MS) / 1000));
  const n = Math.floor(samples.length / hop);
  if (n < 4) return [];
  // Pre-emphasis favours clicks and drum hits over low hum.
  const energy = new Float64Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) {
      const x = samples[j]! - 0.97 * prev;
      prev = samples[j]!;
      e += x * x;
    }
    energy[i] = Math.log1p(1e4 * (e / hop));
  }
  const flux: number[] = [0];
  for (let i = 1; i < n; i++) flux.push(Math.max(0, energy[i]! - energy[i - 1]!));
  const m = mean(flux);
  const sd = Math.sqrt(mean(flux.map((f) => (f - m) ** 2)));
  const threshold = m + 1.5 * sd;
  if (!(threshold > 0)) return [];
  const peakRadius = Math.round(50 / HOP_MS);
  const minGap = Math.round(80 / HOP_MS);
  const onsets: Onset[] = [];
  let lastIdx = -Infinity;
  for (let i = 1; i < n; i++) {
    const f = flux[i]!;
    if (f < threshold) continue;
    let isPeak = true;
    for (let k = Math.max(1, i - peakRadius); k <= Math.min(n - 1, i + peakRadius); k++) {
      if (flux[k]! > f || (flux[k]! === f && k < i)) {
        isPeak = false;
        break;
      }
    }
    if (!isPeak || i - lastIdx < minGap) continue;
    lastIdx = i;
    // Refine to the first sample in this hop or the one before that reaches 30% of the local peak.
    const from = Math.max(0, (i - 1) * hop);
    const to = Math.min(samples.length, (i + 1) * hop);
    let peak = 0;
    for (let j = from; j < to; j++) peak = Math.max(peak, Math.abs(samples[j]!));
    let at = i * hop;
    for (let j = from; j < to; j++) {
      if (Math.abs(samples[j]!) >= 0.3 * peak) {
        at = j;
        break;
      }
    }
    onsets.push({ tMs: (at / sampleRate) * 1000, strength: f });
  }
  return onsets;
}

/** Fits a steady beat near the target tempo to the onsets. */
export function fitBeatGrid(onsets: readonly Onset[], durationMs: number, opts: BeatDetectOptions): BeatGrid | BeatGridFailure {
  const bpm0 = opts.targetBpm;
  if (bpm0 == null || !Number.isFinite(bpm0) || bpm0 <= 0) return { reason: "no_target_bpm", detail: "The game has no target tempo, so there's no beat to look for." };
  const tol = opts.tempoTolerance ?? 0.06;
  const win = opts.matchWindowMs ?? 25;
  const minBeats = opts.minBeats ?? 6;
  const minShare = opts.minMatchedShare ?? 0.6;
  const i0 = 60000 / bpm0;
  if (durationMs < i0 * minBeats) return { reason: "too_short", detail: `The clip is shorter than ${minBeats} beats at ${bpm0} BPM.` };
  if (onsets.length < minBeats) return { reason: "no_onsets", detail: "No metronome clicks or beats were heard in the recording." };

  // Keep the strongest 400 onsets so dense music stays quick to fit.
  const kept = onsets.length > 400 ? [...onsets].sort((x, y) => y.strength - x.strength).slice(0, 400) : [...onsets];
  const times = kept.map((o) => o.tMs).sort((x, y) => x - y);
  let best: { interval: number; anchor: number; count: number } | null = null;
  const steps = 80;
  for (let s = 0; s <= steps; s++) {
    const interval = i0 * (1 - tol + (2 * tol * s) / steps);
    for (const anchor of times) {
      let count = 0;
      for (const t of times) {
        const k = Math.round((t - anchor) / interval);
        if (Math.abs(t - (anchor + k * interval)) <= win) count++;
      }
      if (!best || count > best.count || (count === best.count && Math.abs(interval - i0) < Math.abs(best.interval - i0))) best = { interval, anchor, count };
    }
  }
  if (!best) return { reason: "no_onsets", detail: "No metronome clicks or beats were heard in the recording." };

  // Least squares on the matched onsets: t = a + k·I (one onset per beat, the closest).
  const byK = new Map<number, number>();
  for (const t of times) {
    const k = Math.round((t - best.anchor) / best.interval);
    const d = Math.abs(t - (best.anchor + k * best.interval));
    if (d > win) continue;
    const cur = byK.get(k);
    if (cur == null || d < Math.abs(cur - (best.anchor + k * best.interval))) byK.set(k, t);
  }
  const pts = [...byK.entries()].sort((a, b) => a[0] - b[0]);
  if (pts.length < minBeats) return { reason: "no_steady_beat", detail: `Only ${pts.length} sounds fell on a steady beat near ${bpm0} BPM.` };
  const ks = pts.map((p) => p[0]);
  const ts = pts.map((p) => p[1]);
  const mk = mean(ks);
  const mt = mean(ts);
  let num = 0;
  let den = 0;
  for (let i = 0; i < ks.length; i++) {
    num += (ks[i]! - mk) * (ts[i]! - mt);
    den += (ks[i]! - mk) ** 2;
  }
  const interval = den > 0 ? num / den : best.interval;
  const a = mt - interval * mk;
  const residualMs = Math.sqrt(mean(ks.map((k, i) => (ts[i]! - (a + k * interval)) ** 2)));
  const kFirst = ks[0]!;
  const kLast = ks[ks.length - 1]!;
  const span = kLast - kFirst + 1;
  const matchedShare = pts.length / span;
  if (matchedShare < minShare) return { reason: "no_steady_beat", detail: `Only ${Math.round(matchedShare * 100)}% of beats near ${bpm0} BPM were heard.` };
  const timestampsMs: number[] = [];
  for (let k = kFirst; k <= kLast; k++) {
    const t = a + k * interval;
    if (t >= 0 && t <= durationMs) timestampsMs.push(Math.round(t * 10) / 10);
  }
  return {
    version: BEAT_DETECT_VERSION,
    timestampsMs,
    intervalMs: Math.round(interval * 100) / 100,
    bpm: Math.round((60000 / interval) * 100) / 100,
    matchedShare: Math.round(matchedShare * 1000) / 1000,
    matchedOnsets: pts.length,
    residualMs: Math.round(residualMs * 10) / 10,
  };
}

export function isBeatGrid(x: BeatGrid | BeatGridFailure): x is BeatGrid {
  return (x as BeatGrid).timestampsMs != null;
}

/** Samples → beat grid on the recording's clock, shifted by `offsetMs` onto the video's clock. */
export function detectBeatGrid(samples: Float32Array, sampleRate: number, opts: BeatDetectOptions & { offsetMs?: number }): BeatGrid | BeatGridFailure {
  const durationMs = (samples.length / sampleRate) * 1000;
  const onsets = detectOnsets(samples, sampleRate);
  const grid = fitBeatGrid(onsets, durationMs, opts);
  if (!isBeatGrid(grid) || !opts.offsetMs) return grid;
  return { ...grid, timestampsMs: grid.timestampsMs.map((t) => Math.round((t + opts.offsetMs!) * 10) / 10).filter((t) => t >= 0) };
}
