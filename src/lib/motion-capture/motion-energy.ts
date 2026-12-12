/**
 * Motion-energy scan over coarse frames: locates where the athlete moves fast enough
 * to need dense sampling. Uses actual frame timestamps and a body-size scale so the
 * threshold does not depend on camera distance. Pure; never fills gaps.
 */

import type { DenseWindow, MotionFrame } from "@/lib/motion-capture/types";

const KEY_LANDMARKS = [
  "left_shoulder",
  "right_shoulder",
  "left_hip",
  "right_hip",
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle",
  "left_wrist",
  "right_wrist",
] as const;

const VIS_FLOOR = 0.5;

export interface MotionInterval {
  startMs: number;
  endMs: number;
  /** Mean key-landmark speed in torso lengths per second; null when not measurable. */
  speed: number | null;
}

export interface MotionScanOptions {
  aspectRatio: number; // displayWidth / displayHeight
  /** Absolute floor (torso lengths / s) below which nothing is "fast". */
  absoluteFloor?: number;
  /** Fraction of the clip's p90 speed that defines a motion window. */
  relativeThreshold?: number;
}

type Frameish = Pick<MotionFrame, "timestampMs" | "landmarks">;

function torsoLength(f: Frameish, ar: number): number | null {
  const l = f.landmarks;
  const pts = [l.left_shoulder, l.right_shoulder, l.left_hip, l.right_hip];
  if (pts.some((pt) => !pt || (pt.visibility ?? 0) < VIS_FLOOR)) return null;
  const sx = ((pts[0]!.x + pts[1]!.x) / 2) * ar;
  const sy = (pts[0]!.y + pts[1]!.y) / 2;
  const hx = ((pts[2]!.x + pts[3]!.x) / 2) * ar;
  const hy = (pts[2]!.y + pts[3]!.y) / 2;
  const d = Math.hypot(sx - hx, sy - hy);
  return d > 1e-4 ? d : null;
}

export function intervalSpeed(a: Frameish, b: Frameish, aspectRatio: number): number | null {
  const dt = (b.timestampMs - a.timestampMs) / 1000;
  if (!(dt > 0)) return null;
  const scaleA = torsoLength(a, aspectRatio);
  const scaleB = torsoLength(b, aspectRatio);
  if (scaleA == null || scaleB == null) return null;
  const scale = (scaleA + scaleB) / 2;
  let sum = 0;
  let n = 0;
  for (const name of KEY_LANDMARKS) {
    const pa = a.landmarks[name];
    const pb = b.landmarks[name];
    if (!pa || !pb) continue;
    if ((pa.visibility ?? 0) < VIS_FLOOR || (pb.visibility ?? 0) < VIS_FLOOR) continue;
    sum += Math.hypot((pb.x - pa.x) * aspectRatio, pb.y - pa.y);
    n += 1;
  }
  if (n < 3) return null;
  return sum / n / scale / dt;
}

/** Consecutive coarse intervals with their speed (null = unmeasurable). */
export function scanMotion(frames: readonly Frameish[], aspectRatio: number): MotionInterval[] {
  const sorted = [...frames].sort((x, y) => x.timestampMs - y.timestampMs);
  const out: MotionInterval[] = [];
  for (let i = 1; i < sorted.length; i++) {
    out.push({
      startMs: sorted[i - 1]!.timestampMs,
      endMs: sorted[i]!.timestampMs,
      speed: intervalSpeed(sorted[i - 1]!, sorted[i]!, aspectRatio),
    });
  }
  return out;
}

function percentile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const idx = Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))));
  return s[idx]!;
}

/**
 * Turn coarse intervals into dense windows. Intervals above threshold are kept,
 * padded by `padMs` on each side (onset precedes the first fast coarse interval),
 * then merged and clamped to [0, durationMs].
 */
export function findMotionWindows(
  intervals: readonly MotionInterval[],
  durationMs: number,
  opts: { absoluteFloor?: number; relativeThreshold?: number; padMs?: number } = {}
): DenseWindow[] {
  const floor = opts.absoluteFloor ?? 0.4;
  const rel = opts.relativeThreshold ?? 0.3;
  const measured = intervals.map((i) => i.speed).filter((s): s is number => s != null);
  if (measured.length === 0) return [];
  const threshold = Math.max(floor, rel * percentile(measured, 0.9));
  const coarseStep =
    intervals.length > 0
      ? intervals.reduce((a, i) => a + (i.endMs - i.startMs), 0) / intervals.length
      : 0;
  const pad = opts.padMs ?? coarseStep;

  const raw: Array<[number, number]> = [];
  for (const i of intervals) {
    if (i.speed != null && i.speed >= threshold) {
      raw.push([Math.max(0, i.startMs - pad), Math.min(durationMs, i.endMs + pad)]);
    }
  }
  raw.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const w of raw) {
    const last = merged[merged.length - 1];
    if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
    else merged.push([w[0], w[1]]);
  }
  return merged.map(([startMs, endMs]) => ({ startMs, endMs, reason: "motion_energy" as const }));
}
