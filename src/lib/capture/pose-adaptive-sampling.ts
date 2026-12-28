/**
 * Adaptive bounded sampling for client pose extraction.
 * First-step phases are biased into the early/mid window without inventing frames.
 */

import {
  REP_ANALYSIS_MAX_SAMPLES,
  POSE_HARD_MAX_SAMPLES,
  POSE_INITIAL_SAMPLE_COUNT,
  POSE_REFINEMENT_SAMPLE_COUNT,
} from "@/lib/capture/pose-stage-budgets";
import { areTimestampsMonotonic } from "@/lib/capture/pose-timestamps";

/** Phase windows as fractions of usable duration for first-step acceleration. */
export const FIRST_STEP_PHASE_WINDOWS = [
  { id: "starting_posture", start: 0.0, end: 0.12 },
  { id: "initial_projection", start: 0.1, end: 0.28 },
  { id: "first_ground_contacts", start: 0.22, end: 0.48 },
  { id: "early_acceleration", start: 0.4, end: 0.72 },
] as const;

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function uniqueSortedMs(values: number[]): number[] {
  const sorted = [...new Set(values.map((v) => Math.round(v)))].sort((a, b) => a - b);
  const out: number[] = [];
  let last = -1;
  for (const ts of sorted) {
    let t = ts;
    if (t <= last) t = last + 1;
    out.push(t);
    last = t;
  }
  return out;
}

function usableDurationMs(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const endPadSec = Math.min(1 / 30, durationSec * 0.02);
  return Math.max(durationSec - endPadSec, 0) * 1000;
}

/** Uniform fallback (non first-step or unknown movement). */
export function buildUniformSampleTimestampsMs(
  durationSec: number,
  sampleCount: number
): number[] {
  const usableMs = usableDurationMs(durationSec);
  if (usableMs <= 0 || sampleCount <= 0) return [];
  const n = Math.min(POSE_HARD_MAX_SAMPLES, Math.max(1, Math.floor(sampleCount)));
  const denom = Math.max(n - 1, 1);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    out.push(n === 1 ? 0 : Math.round((usableMs * i) / denom));
  }
  return uniqueSortedMs(out);
}

/**
 * Rep Analysis only: evenly spaced samples at `hz`, capped at
 * REP_ANALYSIS_MAX_SAMPLES. When the clip is long enough to hit the cap, the
 * spacing widens rather than dropping the end of the clip.
 */
export function buildDenseSampleTimestampsMs(durationSec: number, hz: number): number[] {
  const usableMs = usableDurationMs(durationSec);
  if (usableMs <= 0 || !Number.isFinite(hz) || hz <= 0) return [];
  const wanted = Math.floor((usableMs / 1000) * hz) + 1;
  const n = Math.min(REP_ANALYSIS_MAX_SAMPLES, Math.max(2, wanted));
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(Math.round((usableMs * i) / (n - 1)));
  return uniqueSortedMs(out);
}

/**
 * Initial first-step sample set: phase-biased, bounded, monotonic.
 */
export function buildFirstStepInitialTimestampsMs(
  durationSec: number,
  initialCount = POSE_INITIAL_SAMPLE_COUNT
): number[] {
  const usableMs = usableDurationMs(durationSec);
  if (usableMs <= 0) return [];
  const n = Math.min(
    POSE_HARD_MAX_SAMPLES,
    Math.max(8, Math.min(POSE_INITIAL_SAMPLE_COUNT, Math.floor(initialCount)))
  );
  const perPhase = Math.max(2, Math.floor(n / FIRST_STEP_PHASE_WINDOWS.length));
  const stamps: number[] = [];
  for (const phase of FIRST_STEP_PHASE_WINDOWS) {
    const start = clamp01(phase.start) * usableMs;
    const end = clamp01(phase.end) * usableMs;
    const span = Math.max(end - start, 1);
    for (let i = 0; i < perPhase; i++) {
      const t = start + (span * i) / Math.max(perPhase - 1, 1);
      stamps.push(Math.round(t));
    }
  }
  // Ensure start + a late-early marker exist.
  stamps.push(0, Math.round(usableMs * 0.65));
  const trimmed = uniqueSortedMs(stamps).slice(0, n);
  return areTimestampsMonotonic(trimmed) ? trimmed : uniqueSortedMs(trimmed);
}

/**
 * Refinement around early acceleration when some landmarks exist but count is low.
 */
export function buildFirstStepRefinementTimestampsMs(
  durationSec: number,
  existing: readonly number[],
  refinementCount = POSE_REFINEMENT_SAMPLE_COUNT
): number[] {
  const usableMs = usableDurationMs(durationSec);
  if (usableMs <= 0) return [];
  const budget = Math.min(
    POSE_REFINEMENT_SAMPLE_COUNT,
    Math.max(0, POSE_HARD_MAX_SAMPLES - existing.length),
    Math.floor(refinementCount)
  );
  if (budget <= 0) return [];
  const windowStart = usableMs * 0.08;
  const windowEnd = usableMs * 0.55;
  const span = Math.max(windowEnd - windowStart, 1);
  const existingSet = new Set(existing.map((t) => Math.round(t)));
  const candidates: number[] = [];
  for (let i = 0; i < budget * 3 && candidates.length < budget; i++) {
    const t = Math.round(windowStart + (span * (i + 0.5)) / (budget * 3));
    if (!existingSet.has(t)) {
      candidates.push(t);
      existingSet.add(t);
    }
  }
  return uniqueSortedMs(candidates).slice(0, budget);
}

export function assertSamplePlanValid(
  durationSec: number,
  timestampsMs: readonly number[],
  maxSamples: number = POSE_HARD_MAX_SAMPLES
): boolean {
  if (!areTimestampsMonotonic(timestampsMs)) return false;
  const usableMs = usableDurationMs(durationSec);
  if (timestampsMs.length === 0 || timestampsMs.length > maxSamples) return false;
  return timestampsMs.every((t) => t >= 0 && t <= usableMs + 1);
}
