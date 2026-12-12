/**
 * Source frame-rate estimation from presented media times. Pure.
 */

import type { FrameRateSource } from "@/lib/motion-capture/types";

export const NOMINAL_ASSUMED_FRAME_RATE_HZ = 30;

const COMMON_RATES_HZ = [
  23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 90, 100, 119.88, 120, 240,
] as const;

export interface FrameRateEstimate {
  rateHz: number;
  source: FrameRateSource;
  /** Distinct frame intervals the estimate rests on. */
  intervalCount: number;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Snap to a common camera rate when within 2%; otherwise keep the measured rate. */
export function snapFrameRate(rateHz: number): number {
  let best = rateHz;
  let bestErr = Infinity;
  for (const r of COMMON_RATES_HZ) {
    const err = Math.abs(r - rateHz) / r;
    if (err < bestErr) {
      bestErr = err;
      best = r;
    }
  }
  return bestErr <= 0.02 ? best : Math.round(rateHz * 100) / 100;
}

/**
 * Estimate frame rate from presented media times (seconds or ms — pass `unit`)
 * collected while stepping through the clip in increments smaller than one frame.
 * Consecutive *distinct* presented times are adjacent decoded frames.
 */
export function estimateFrameRateFromPresentedTimes(
  presentedTimesMs: readonly number[],
  minIntervals = 2
): FrameRateEstimate {
  const distinct: number[] = [];
  for (const t of presentedTimesMs) {
    if (!Number.isFinite(t)) continue;
    const last = distinct[distinct.length - 1];
    if (last === undefined || Math.abs(t - last) > 0.5) distinct.push(t);
  }
  const intervals: number[] = [];
  for (let i = 1; i < distinct.length; i++) {
    const d = distinct[i]! - distinct[i - 1]!;
    // Plausible camera intervals: 240 fps .. 10 fps.
    if (d >= 4 && d <= 100) intervals.push(d);
  }
  if (intervals.length < minIntervals) {
    return {
      rateHz: NOMINAL_ASSUMED_FRAME_RATE_HZ,
      source: "assumed_nominal",
      intervalCount: intervals.length,
    };
  }
  const rate = 1000 / median(intervals);
  return {
    rateHz: snapFrameRate(rate),
    source: "measured_presented_frames",
    intervalCount: intervals.length,
  };
}
