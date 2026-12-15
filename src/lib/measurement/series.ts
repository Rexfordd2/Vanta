/**
 * Time series built from captured frames.
 *
 * A series is split into runs wherever consecutive samples are further apart than
 * `maxGapMs` (a dropped or excluded frame). Smoothing and differentiation happen inside
 * a run only; nothing is interpolated across a gap.
 */

export interface Sample {
  t: number;
  v: number;
}

export type Run = Sample[];

/** A fixed gap limit, or one that depends on where the pair of samples falls. */
export type GapLimit = number | ((aMs: number, bMs: number) => number);

export function gapLimitAt(limit: GapLimit, aMs: number, bMs: number): number {
  return typeof limit === "number" ? limit : limit(aMs, bMs);
}

export function splitRuns(samples: readonly Sample[], maxGapMs: GapLimit): Run[] {
  const sorted = [...samples].filter((s) => Number.isFinite(s.t) && Number.isFinite(s.v)).sort((a, b) => a.t - b.t);
  const runs: Run[] = [];
  let cur: Run = [];
  for (const s of sorted) {
    const prev = cur[cur.length - 1];
    if (prev && s.t === prev.t) continue;
    if (prev && s.t - prev.t > gapLimitAt(maxGapMs, prev.t, s.t)) {
      runs.push(cur);
      cur = [];
    }
    cur.push(s);
  }
  if (cur.length) runs.push(cur);
  return runs;
}

/** Centered moving average over ±halfWindowMs, using real timestamps. Same length as input. */
export function smoothRun(run: Run, halfWindowMs: number): Run {
  if (halfWindowMs <= 0 || run.length < 3) return run.map((s) => ({ ...s }));
  return run.map((s) => {
    let sum = 0;
    let n = 0;
    for (const o of run) {
      if (Math.abs(o.t - s.t) <= halfWindowMs) {
        sum += o.v;
        n += 1;
      }
    }
    return { t: s.t, v: sum / n };
  });
}

/**
 * Rate of change per second from real timestamps: central difference inside the run,
 * one-sided at its ends. A run of one sample has no derivative.
 */
export function differentiateRun(run: Run): Run {
  if (run.length < 2) return [];
  return run.map((s, i) => {
    const a = run[Math.max(0, i - 1)]!;
    const b = run[Math.min(run.length - 1, i + 1)]!;
    const dt = (b.t - a.t) / 1000;
    return { t: s.t, v: dt > 0 ? (b.v - a.v) / dt : 0 };
  });
}

export function median(values: readonly number[]): number | null {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

export function mean(values: readonly number[]): number | null {
  const v = values.filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export function stdev(values: readonly number[]): number | null {
  const m = mean(values);
  const v = values.filter(Number.isFinite);
  if (m == null || v.length < 2) return null;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}

/** Median spacing between consecutive timestamps, as a rate in Hz. */
export function medianRateHz(timestamps: readonly number[]): number {
  const t = [...timestamps].sort((a, b) => a - b);
  const d: number[] = [];
  for (let i = 1; i < t.length; i++) if (t[i]! > t[i - 1]!) d.push(t[i]! - t[i - 1]!);
  const m = median(d);
  return m && m > 0 ? 1000 / m : 0;
}

/** Half the local frame interval around t: the timing resolution of an event detected at t. */
export function localHalfIntervalMs(timestamps: readonly number[], t: number): number {
  const sorted = [...timestamps].sort((a, b) => a - b);
  let i = sorted.findIndex((x) => x >= t);
  if (i < 0) i = sorted.length - 1;
  const prev = sorted[i - 1];
  const next = sorted[i + 1];
  const gaps = [prev != null ? sorted[i]! - prev : null, next != null ? next - sorted[i]! : null].filter(
    (g): g is number => g != null
  );
  return gaps.length ? Math.max(...gaps) / 2 : 0;
}
