/**
 * The measurement context: the frames a profile may use, in display pixels, with the
 * clip's body length, calibration and timing resolution.
 *
 * Only tracked frames with the whole body in the picture are used. Distances are
 * reported in metres when the calibration supports it and in body lengths otherwise.
 */

import type { CameraView, MotionCaptureSession, MotionFrame } from "@/lib/motion-capture/types";
import type { FrameSize, Pt } from "./geometry";
import { bodyLengthPx } from "./body";
import { resolveCalibration, type CalibrationInput } from "./calibration";
import { localHalfIntervalMs, median, medianRateHz, splitRuns, type Run, type Sample } from "./series";
import type { CalibrationResult, MeasurementUnit } from "./types";

/** A gap longer than this many median frame intervals splits a series. */
export const GAP_FACTOR = 2.5;

export interface MeasureContext {
  frames: MotionFrame[];
  times: number[];
  size: FrameSize;
  view: CameraView;
  rateHz: number;
  maxGapMs: number;
  bodyLengthPx: number | null;
  calibration: CalibrationResult;
  framesAvailable: number;
  framesExcludedPartial: number;
}

export function buildContext(
  session: MotionCaptureSession,
  opts: { view?: CameraView; calibration?: CalibrationInput } = {}
): MeasureContext {
  const size: FrameSize = { width: session.video.displayWidth, height: session.video.displayHeight };
  const all = [...session.frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const frames = all.filter((f) => f.framing === "full");
  const times = frames.map((f) => f.timestampMs);
  const rateHz = medianRateHz(times);
  const interval = rateHz > 0 ? 1000 / rateHz : 0;
  const view = opts.view ?? session.declaredView;
  const bl = bodyLengthPx(frames, size);
  return {
    frames,
    times,
    size,
    view,
    rateHz,
    maxGapMs: interval * GAP_FACTOR,
    bodyLengthPx: bl,
    calibration: resolveCalibration(opts.calibration, { size, view, bodyLengthPx: bl }),
    framesAvailable: all.length,
    framesExcludedPartial: all.length - frames.length,
  };
}

/** A per-frame value over the usable frames, split into gap-free runs. */
export function seriesOf(ctx: MeasureContext, fn: (f: MotionFrame) => number | null): { samples: Sample[]; runs: Run[] } {
  const samples: Sample[] = [];
  for (const f of ctx.frames) {
    const v = fn(f);
    if (v != null && Number.isFinite(v)) samples.push({ t: f.timestampMs, v });
  }
  return { samples, runs: splitRuns(samples, ctx.maxGapMs) };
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
