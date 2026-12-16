/**
 * The measurement context: the frames a profile may use, in display pixels, with the
 * clip's body length, calibration and timing resolution.
 *
 * Only tracked frames with the whole body in the picture are used, with one exception:
 * rep counting (repContext) also uses frames where only body points it doesn't follow are
 * outside the picture. Distances are reported in metres when the calibration supports it
 * and in body lengths otherwise.
 */

import type { CameraView, MotionCaptureSession, MotionFrame, SamplingPlanSummary } from "@/lib/motion-capture/types";
import type { FrameSize, Pt } from "./geometry";
import { bodyLengthPx } from "./body";
import { resolveCalibration, type CalibrationInput } from "./calibration";
import { gapLimitAt, localHalfIntervalMs, median, medianRateHz, splitRuns, type GapLimit, type Run, type Sample } from "./series";
import type { CalibrationResult, MeasurementUnit } from "./types";

/** A gap longer than this many median frame intervals splits a series. */
export const GAP_FACTOR = 2.5;

export interface MeasureContext {
  frames: MotionFrame[];
  times: number[];
  size: FrameSize;
  view: CameraView;
  rateHz: number;
  /** GAP_FACTOR × the median frame interval: a tolerance, and the gap limit when no plan applies. */
  maxGapMs: number;
  /**
   * The gap limit for a pair of frames. The capture plan samples slow stretches at its coarse
   * rate and fast ones at its dense rate, so a coarse step is planned sampling, not a dropped
   * frame: a pair splits a series only when it is GAP_FACTOR × the interval planned there
   * apart (never less than GAP_FACTOR × the median interval).
   */
  gapLimitMs: GapLimit;
  bodyLengthPx: number | null;
  calibration: CalibrationResult;
  framesAvailable: number;
  framesExcludedPartial: number;
  /** Side-view frames dropped because the skeleton was turned round (see reversedTrunkFrames). */
  framesExcludedReversed: number;
  /** Every tracked frame, in time order, whatever its framing. */
  allFrames: MotionFrame[];
  sampling: SamplingPlanSummary | null;
}

export function buildContext(
  session: MotionCaptureSession,
  opts: { view?: CameraView; calibration?: CalibrationInput } = {}
): MeasureContext {
  const size: FrameSize = { width: session.video.displayWidth, height: session.video.displayHeight };
  const view = opts.view ?? session.declaredView;
  const sorted = [...session.frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const reversed = view === "sagittal" ? reversedTrunkFrames(sorted, size) : new Set<MotionFrame>();
  const all = sorted.filter((f) => !reversed.has(f));
  const frames = all.filter((f) => f.framing === "full");
  const times = frames.map((f) => f.timestampMs);
  const rateHz = medianRateHz(times);
  const interval = rateHz > 0 ? 1000 / rateHz : 0;
  const bl = bodyLengthPx(frames, size);
  return {
    frames,
    times,
    size,
    view,
    rateHz,
    maxGapMs: interval * GAP_FACTOR,
    gapLimitMs: plannedGapLimit(session.sampling, interval),
    bodyLengthPx: bl,
    calibration: resolveCalibration(opts.calibration, { size, view, bodyLengthPx: bl }),
    framesAvailable: sorted.length,
    framesExcludedPartial: all.length - frames.length,
    framesExcludedReversed: reversed.size,
    allFrames: all,
    sampling: session.sampling ?? null,
  };
}

/**
 * The context for following one body point and one joint through reps. Besides the
 * whole-body frames it keeps frames that are partial only because body points it doesn't
 * use are outside the picture: in a push-up filmed from the side the feet often leave the
 * frame, and the shoulders and elbows are still seen. `needed` holds joint names without
 * a side ("shoulder", "elbow"). Frames that collapsed (the model's pose fell apart) stay
 * out. Body length and calibration still come from whole-body frames only.
 */
export function repContext(ctx: MeasureContext, needed: readonly string[]): MeasureContext {
  const keep = new Set(needed);
  const usable = (f: MotionFrame) =>
    f.framing === "full" ||
    (f.partialReason === "cut_off" &&
      (f.cutOffLandmarks ?? []).length > 0 &&
      (f.cutOffLandmarks ?? []).every((n) => !keep.has(n.replace(/^(left|right)_/, ""))));
  const frames = ctx.allFrames.filter(usable);
  const times = frames.map((f) => f.timestampMs);
  const rateHz = medianRateHz(times);
  const interval = rateHz > 0 ? 1000 / rateHz : 0;
  const planned = plannedGapLimit(ctx.sampling, interval);
  return {
    ...ctx,
    frames,
    times,
    rateHz,
    maxGapMs: interval * GAP_FACTOR,
    // A frame or two dropped as turned round leaves a hole of 0.2-0.3 s; a rep isn't that short.
    gapLimitMs: (a, b) => Math.max(gapLimitAt(planned, a, b), REP_BRIDGE_MS),
    framesExcludedPartial: ctx.allFrames.length - frames.length,
  };
}

/** Rep counting carries a series across holes up to this long. */
export const REP_BRIDGE_MS = 300;

/** A trunk turned further than this from the clip's usual direction is a turned-round skeleton. */
export const REVERSED_TRUNK_DEG = 120;
/** The clip's trunk directions must agree at least this much (mean resultant length) to judge. */
export const TRUNK_AGREEMENT_MIN = 0.5;

/**
 * Frames whose skeleton faces the opposite way to the rest of a side-view clip. On a push-up
 * filmed from the side with the feet out of the picture, the model now and then turned the
 * whole skeleton round for a frame or two: head where the hips were, legs folded back over
 * the shoulders. Those frames passed the edge check and moved the shoulders by most of a
 * body length, which read as extra reps. In a side view a real body doesn't turn its trunk
 * (hip centre → shoulder centre) round by more than 120° within a drill, so such frames are
 * dropped. The usual direction is the mean over the clip, so this assumes most frames are
 * right, and nothing is dropped when the directions don't agree enough to have a usual one.
 */
export function reversedTrunkFrames(frames: readonly MotionFrame[], size: FrameSize): Set<MotionFrame> {
  const dirs: Array<{ f: MotionFrame; a: number }> = [];
  for (const f of frames) {
    const L = f.landmarks;
    const ls = L.left_shoulder, rs = L.right_shoulder, lh = L.left_hip, rh = L.right_hip;
    if (!ls || !rs || !lh || !rh) continue;
    const sx = ((ls.x + rs.x) / 2) * size.width, sy = ((ls.y + rs.y) / 2) * size.height;
    const hx = ((lh.x + rh.x) / 2) * size.width, hy = ((lh.y + rh.y) / 2) * size.height;
    if (![sx, sy, hx, hy].every(Number.isFinite) || (sx === hx && sy === hy)) continue;
    dirs.push({ f, a: Math.atan2(sy - hy, sx - hx) });
  }
  const out = new Set<MotionFrame>();
  if (dirs.length < 5) return out;
  const cx = dirs.reduce((s, d) => s + Math.cos(d.a), 0) / dirs.length;
  const cy = dirs.reduce((s, d) => s + Math.sin(d.a), 0) / dirs.length;
  if (Math.hypot(cx, cy) < TRUNK_AGREEMENT_MIN) return out;
  const mean = Math.atan2(cy, cx);
  const limit = (REVERSED_TRUNK_DEG * Math.PI) / 180;
  for (const d of dirs) {
    const dev = Math.abs(((d.a - mean + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    if (dev > limit) out.add(d.f);
  }
  return out;
}

/**
 * Gap limit from the capture plan. Without dense windows the plan doesn't say where it
 * sampled slower, so the median-interval limit applies everywhere.
 */
export function plannedGapLimit(plan: SamplingPlanSummary | null | undefined, medianIntervalMs: number): GapLimit {
  const fixed = medianIntervalMs * GAP_FACTOR;
  const windows = plan?.denseWindows ?? [];
  if (!plan || !windows.length || !(plan.coarseRateHz > 0) || !(plan.denseRateHz > 0)) return fixed;
  const dense = Math.max(medianIntervalMs, 1000 / plan.denseRateHz) * GAP_FACTOR;
  const coarse = Math.max(medianIntervalMs, 1000 / plan.coarseRateHz) * GAP_FACTOR;
  return (a, b) => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return windows.some((w) => lo >= w.startMs && hi <= w.endMs) ? dense : coarse;
  };
}

/** A per-frame value over the usable frames, split into gap-free runs. */
export function seriesOf(ctx: MeasureContext, fn: (f: MotionFrame) => number | null): { samples: Sample[]; runs: Run[] } {
  const samples: Sample[] = [];
  for (const f of ctx.frames) {
    const v = fn(f);
    if (v != null && Number.isFinite(v)) samples.push({ t: f.timestampMs, v });
  }
  return { samples, runs: splitRuns(samples, ctx.gapLimitMs) };
}

/** Pixel position → body lengths. Callers check ctx.bodyLengthPx first. */
export function toBl(ctx: MeasureContext, px: number): number {
  return px / (ctx.bodyLengthPx as number);
}

export function halfInterval(ctx: MeasureContext, t: number): number {
  return localHalfIntervalMs(ctx.times, t);
}

/**
 * A distance or speed measured in body lengths, converted to metres when the clip is
 * calibrated (or approximately calibrated). Returns the value, its unit and the
 * calibration status to record with it.
 */
export function scaleDistance(
  ctx: MeasureContext,
  bl: number,
  kind: "distance" | "speed"
): { value: number; unit: MeasurementUnit; calibrated: boolean } {
  const c = ctx.calibration;
  if ((c.status === "calibrated" || c.status === "approximate") && c.metresPerPixel && ctx.bodyLengthPx) {
    return { value: bl * ctx.bodyLengthPx * c.metresPerPixel, unit: kind === "distance" ? "m" : "m_per_s", calibrated: true };
  }
  return { value: bl, unit: kind === "distance" ? "bl" : "bl_per_s", calibrated: false };
}

/** Index of the frame nearest to t. */
export function frameAt(ctx: MeasureContext, t: number): MotionFrame | null {
  let best: MotionFrame | null = null;
  let d = Infinity;
  for (const f of ctx.frames) {
    const e = Math.abs(f.timestampMs - t);
    if (e < d) {
      d = e;
      best = f;
    }
  }
  return best;
}

export function frameTimesBetween(ctx: MeasureContext, a: number, b: number): number[] {
  return ctx.times.filter((t) => t >= a && t <= b);
}

export function medianOf(points: Array<Pt | null>, axis: "x" | "y"): number | null {
  return median(points.filter((p): p is Pt => p != null).map((p) => p[axis]));
}

/**
 * A clip at exactly the required rate passes: frame times carry rounding, so a 24 fps
 * clip's median spacing can read as 23.99 Hz. 2% of slack covers that and nothing more
 * (25 Hz still fails a 30 Hz floor, 23 Hz still fails 24).
 */
export const RATE_SLACK = 0.98;
export const meetsRate = (rateHz: number, minHz: number) => rateHz >= minHz * RATE_SLACK;
