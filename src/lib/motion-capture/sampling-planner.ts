/**
 * Adaptive two-pass sampling planner. Pure.
 *
 * Timestamps land on the centre of source frames ((i + 0.5) / fps) so a seek resolves
 * to one decoded frame and two requests never target the same frame. Rates are capped
 * by the source frame rate: the planner never asks for frames that do not exist.
 */

import type { CaptureProfile } from "@/lib/motion-capture/capture-profiles";
import type { DenseWindow } from "@/lib/motion-capture/types";

/** Share of the frame budget the coarse scan may use. */
export const COARSE_BUDGET_SHARE = 0.35;

export interface PlannedSample {
  frameNumber: number;
  timestampMs: number;
}

export interface CoarsePlan {
  samples: PlannedSample[];
  rateHz: number;
}

export interface DensePlan {
  samples: PlannedSample[];
  rateHz: number;
  windows: DenseWindow[];
  /** True when the budget forced a rate below the profile target. */
  budgetLimited: boolean;
}

export function frameCount(durationMs: number, fps: number): number {
  if (!(durationMs > 0) || !(fps > 0)) return 0;
  return Math.max(1, Math.floor((durationMs / 1000) * fps));
}

export function frameCenterMs(frameNumber: number, fps: number): number {
  return ((frameNumber + 0.5) * 1000) / fps;
}

function stepFor(fps: number, rateHz: number): number {
  return Math.max(1, Math.round(fps / Math.max(rateHz, 0.001)));
}

export function planCoarsePass(
  durationMs: number,
  fps: number,
  profile: Pick<CaptureProfile, "coarseRateHz">,
  maxProcessedFrames: number
): CoarsePlan {
  const total = frameCount(durationMs, fps);
  if (total === 0) return { samples: [], rateHz: 0 };
  const coarseBudget = Math.max(8, Math.floor(maxProcessedFrames * COARSE_BUDGET_SHARE));
  let step = stepFor(fps, profile.coarseRateHz);
  if (Math.ceil(total / step) > coarseBudget) step = Math.ceil(total / coarseBudget);
  const samples: PlannedSample[] = [];
  for (let f = Math.floor(step / 2); f < total; f += step) {
    samples.push({ frameNumber: f, timestampMs: frameCenterMs(f, fps) });
  }
  if (samples.length === 0) samples.push({ frameNumber: 0, timestampMs: frameCenterMs(0, fps) });
  return { samples, rateHz: fps / step };
}

/**
 * Dense pass inside motion windows. If the budget cannot cover the windows at the
 * profile's target rate, the rate is lowered uniformly (even coverage beats a
 * truncated window). Frames already sampled are excluded.
 */
export function planDensePass(
  windows: readonly DenseWindow[],
  durationMs: number,
  fps: number,
  profile: Pick<CaptureProfile, "targetDenseRateHz">,
  remainingBudget: number,
  alreadySampled: ReadonlySet<number>
): DensePlan {
  const total = frameCount(durationMs, fps);
  if (total === 0 || windows.length === 0 || remainingBudget <= 0) {
    return { samples: [], rateHz: 0, windows: [...windows], budgetLimited: remainingBudget <= 0 };
  }
  const frameRanges = windows.map((w) => {
    const a = Math.max(0, Math.floor((w.startMs / 1000) * fps));
    const b = Math.min(total - 1, Math.ceil((w.endMs / 1000) * fps));
    return [a, b] as const;
  });
  const windowFrames = frameRanges.reduce((acc, [a, b]) => acc + (b - a + 1), 0);
  const targetRate = Math.min(profile.targetDenseRateHz, fps);
  let step = stepFor(fps, targetRate);
  const countAt = (s: number) => {
    let n = 0;
    for (const [a, b] of frameRanges) {
      for (let f = a; f <= b; f += s) if (!alreadySampled.has(f)) n += 1;
    }
    return n;
  };
  let budgetLimited = false;
  while (countAt(step) > remainingBudget && step < windowFrames) {
    step += 1;
    budgetLimited = true;
  }
  const seen = new Set<number>();
  const samples: PlannedSample[] = [];
  for (const [a, b] of frameRanges) {
    for (let f = a; f <= b; f += step) {
      if (alreadySampled.has(f) || seen.has(f)) continue;
      seen.add(f);
      samples.push({ frameNumber: f, timestampMs: frameCenterMs(f, fps) });
    }
  }
  samples.sort((x, y) => x.frameNumber - y.frameNumber);
  return {
    samples: samples.slice(0, remainingBudget),
    rateHz: fps / step,
    windows: [...windows],
    budgetLimited,
  };
}
