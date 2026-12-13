/**
 * Repetition segmentation for up-down movements (squat, push-up, lunge, generic cycles).
 *
 * The tracked point's height (hip or shoulder centre, image y in body lengths, larger =
 * lower) is smoothed inside each gap-free run and split into alternating tops and
 * bottoms with a hysteresis threshold, so small wobbles never count as reps. A rep is
 * top → bottom → top inside one run. Phase boundaries sit at 10% of the rep's travel
 * from each end.
 */

import type { MotionFrame } from "@/lib/motion-capture/types";
import { differentiateRun, smoothRun, type Run, type Sample } from "./series";

export const PHASE_BAND_SHARE = 0.1;

export interface Extreme extends Sample {
  type: "top" | "bottom";
}

export interface SegmentedRep {
  topStart: Extreme;
  bottom: Extreme;
  topEnd: Extreme;
  /** Leaving the top band. */
  descentStartMs: number;
  /** Entering the bottom band. */
  bottomStartMs: number;
  /** Leaving the bottom band. */
  bottomEndMs: number;
  /** Reaching the top band again. */
  ascentEndMs: number;
  /** Bottom − top heights (bl, positive). */
  travelDown: number;
  travelUp: number;
  /** Height at bottomEnd minus height at ascentEnd (bl travelled while rising between bands). */
  risingTravel: number;
  /** Largest upward speed (bl/s) between bottomEnd and ascentEnd. */
  peakRisingSpeed: number | null;
  run: Run;
}

/** Alternating tops and bottoms with hysteresis `h` (bl). */
export function findExtremes(run: Run, h: number): Extreme[] {
  const out: Extreme[] = [];
  if (run.length < 3) return out;
  let mode: "down" | "up" | null = null;
  let lo = run[0]!;
  let hi = run[0]!;
  let cand = run[0]!;
  for (let i = 1; i < run.length; i++) {
    const s = run[i]!;
    if (mode === null) {
      if (s.v < lo.v) lo = s;
      if (s.v > hi.v) hi = s;
      if (s.v - lo.v >= h) {
        out.push({ ...lo, type: "top" });
        mode = "down";
        cand = s;
      } else if (hi.v - s.v >= h) {
        out.push({ ...hi, type: "bottom" });
        mode = "up";
        cand = s;
      }
    } else if (mode === "down") {
      if (s.v > cand.v) cand = s;
      else if (cand.v - s.v >= h) {
        out.push({ ...cand, type: "bottom" });
        mode = "up";
        cand = s;
      }
    } else {
      if (s.v < cand.v) cand = s;
      else if (s.v - cand.v >= h) {
        out.push({ ...cand, type: "top" });
        mode = "down";
        cand = s;
      }
    }
  }
  const last = out[out.length - 1];
  if (mode && last && Math.abs(cand.v - last.v) >= h) out.push({ ...cand, type: mode === "down" ? "bottom" : "top" });
  return out;
}

function lastWhere(run: Run, from: number, to: number, pred: (s: Sample) => boolean): Sample | null {
  let r: Sample | null = null;
  for (const s of run) if (s.t >= from && s.t <= to && pred(s)) r = s;
  return r;
}
function firstWhere(run: Run, from: number, to: number, pred: (s: Sample) => boolean): Sample | null {
  for (const s of run) if (s.t >= from && s.t <= to && pred(s)) return s;
  return null;
}

export function segmentReps(runs: Run[], opts: { hysteresisBl: number; smoothHalfWindowMs: number }): SegmentedRep[] {
  const reps: SegmentedRep[] = [];
  for (const raw of runs) {
    const run = smoothRun(raw, opts.smoothHalfWindowMs);
    const speed = differentiateRun(run);
    const ex = findExtremes(run, opts.hysteresisBl);
    for (let i = 0; i + 2 < ex.length; i++) {
      const a = ex[i]!;
      const b = ex[i + 1]!;
      const c = ex[i + 2]!;
      if (a.type !== "top" || b.type !== "bottom" || c.type !== "top") continue;
      const down = b.v - a.v;
      const up = b.v - c.v;
      const ds = lastWhere(run, a.t, b.t, (s) => s.v <= a.v + PHASE_BAND_SHARE * down);
      const bs = firstWhere(run, a.t, b.t, (s) => s.v >= b.v - PHASE_BAND_SHARE * down);
      const be = lastWhere(run, b.t, c.t, (s) => s.v >= b.v - PHASE_BAND_SHARE * up);
      const ae = firstWhere(run, b.t, c.t, (s) => s.v <= c.v + PHASE_BAND_SHARE * up);
      if (!ds || !bs || !be || !ae) continue;
      let peak: number | null = null;
      for (const d of speed) if (d.t >= be.t && d.t <= ae.t) peak = Math.max(peak ?? -Infinity, -d.v);
      reps.push({
        topStart: a,
        bottom: b,
        topEnd: c,
        descentStartMs: ds.t,
        bottomStartMs: bs.t,
        bottomEndMs: be.t,
        ascentEndMs: ae.t,
        travelDown: down,
        travelUp: up,
        risingTravel: be.v - ae.v,
        peakRisingSpeed: peak,
        run,
      });
    }
  }
  return reps;
}

export type FrameLookup = (t: number) => MotionFrame | null;
