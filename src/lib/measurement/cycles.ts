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

/**
 * Standing still at the top. The zigzag top is the highest point between reps, which can
 * come from something that isn't the rep: setting the phone down at the start of a clip,
 * or walking up to stop it at the end, moves the hip up or down the picture. When the hip
 * holds still for STILL_WINDOW_MS (within STILL_TOL_SHARE of the rep's travel) somewhere in
 * the upper half of the travel, that still stretch is where the rep starts or ends, and the
 * phase bands are measured from its height instead. A deliberate pause in the upper half of
 * a rep would be read the same way; tempo pauses at the bottom are not affected.
 */
export const STILL_WINDOW_MS = 500;
/** 10% of the travel: standing pose jitter on real clips is about 0.04 body lengths. */
export const STILL_TOL_SHARE = 0.1;
export const STILL_MAX_DEPTH_SHARE = 0.5;
/**
 * The still stretch must also look like standing: the rep's joint (the knee in a squat) within
 * this many degrees of its straightest between the extreme and the bottom. A slow lowering
 * can hold a height for half a second part-way down; the joint shows it isn't the top.
 */
export const STILL_JOINT_TOL_DEG = 20;
const STILL_MIN_SAMPLES = 3;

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
  /**
   * False when the rep's first top is the first frame of its run and the joint there is
   * still bent: frames before it are missing, so the lowering wasn't seen from the top.
   * Likewise endSeen for the last top. Always true when the joint can't be read.
   */
  startSeen: boolean;
  endSeen: boolean;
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

/**
 * The still stretch nearest the bottom, searching from `from` toward `to` (backward when
 * to < from). Returns its height and the end of it nearest the bottom.
 */
function stillTop(run: Run, bottom: Sample, top: Sample, travel: number, jointAt: JointAt): Extreme | null {
  if (!(travel > 0)) return null;
  const backward = top.t < bottom.t;
  const lo = Math.min(top.t, bottom.t);
  const hi = Math.max(top.t, bottom.t);
  const pts = run.filter((s) => s.t >= lo && s.t <= hi);
  const order = backward ? [...pts].reverse() : pts;
  const joints = pts.map((q) => jointAt(q.t)).filter((v): v is number => v != null);
  if (!joints.length) return null;
  const straightest = Math.max(...joints);
  const ceiling = top.v + STILL_MAX_DEPTH_SHARE * travel;
  for (const s of order) {
    if (s.v > ceiling) continue;
    // Tolerance from the travel as seen from this height, not from the extreme, which may
    // be the setup or walk-up and would make a slow start to the lowering look still.
    const tol = STILL_TOL_SHARE * (bottom.v - s.v);
    const j = jointAt(s.t);
    if (j == null || j < straightest - STILL_JOINT_TOL_DEG) continue;
    const win = pts.filter((q) => (backward ? q.t >= s.t - STILL_WINDOW_MS && q.t <= s.t : q.t >= s.t && q.t <= s.t + STILL_WINDOW_MS));
    if (win.length < STILL_MIN_SAMPLES) continue;
    const span = backward ? s.t - win[0]!.t : win[win.length - 1]!.t - s.t;
    if (span < STILL_WINDOW_MS * 0.8) continue;
    const vs = win.map((q) => q.v);
    if (Math.max(...vs) - Math.min(...vs) > tol) continue;
    const level = vs.reduce((x, y) => x + y, 0) / vs.length;
    return { t: s.t, v: level, type: "top" };
  }
  return null;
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

/** The rep's joint angle (degrees, straight = 180) at a time, when it can be read. */
export type JointAt = (t: number) => number | null;

export function segmentReps(
  runs: Run[],
  opts: { hysteresisBl: number; smoothHalfWindowMs: number; jointAt?: JointAt }
): SegmentedRep[] {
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
      // Move a top to the still stretch next to the rep when the extreme lies outside its band.
      let topA: Extreme = a;
      let topC: Extreme = c;
      // Only where the joint can be read: height alone can't tell standing from a pause.
      if (opts.jointAt) {
        const sa = stillTop(run, b, a, b.v - a.v, opts.jointAt);
        if (sa && sa.v > a.v + PHASE_BAND_SHARE * (b.v - a.v)) topA = sa;
        const sc = stillTop(run, b, c, b.v - c.v, opts.jointAt);
        if (sc && sc.v > c.v + PHASE_BAND_SHARE * (b.v - c.v)) topC = sc;
      }
      const down = b.v - topA.v;
      const up = b.v - topC.v;
      const ds = lastWhere(run, a.t, b.t, (s) => s.v <= topA.v + PHASE_BAND_SHARE * down);
      const bs = firstWhere(run, a.t, b.t, (s) => s.v >= b.v - PHASE_BAND_SHARE * down);
      const be = lastWhere(run, b.t, c.t, (s) => s.v >= b.v - PHASE_BAND_SHARE * up);
      const ae = firstWhere(run, b.t, c.t, (s) => s.v <= topC.v + PHASE_BAND_SHARE * up);
      if (!ds || !bs || !be || !ae) continue;
      let peak: number | null = null;
      for (const d of speed) if (d.t >= be.t && d.t <= ae.t) peak = Math.max(peak ?? -Infinity, -d.v);
      let startSeen = true;
      let endSeen = true;
      if (opts.jointAt) {
        const span = run.filter((s) => s.t >= a.t && s.t <= c.t).map((s) => opts.jointAt!(s.t)).filter((v): v is number => v != null);
        const straightest = span.length ? Math.max(...span) : null;
        const bent = (t: number) => {
          const j = opts.jointAt!(t);
          return straightest != null && j != null && j < straightest - STILL_JOINT_TOL_DEG;
        };
        startSeen = !(topA.t === run[0]!.t && bent(topA.t));
        endSeen = !(topC.t === run[run.length - 1]!.t && bent(topC.t));
      }
      reps.push({
        topStart: topA,
        bottom: b,
        topEnd: topC,
        descentStartMs: ds.t,
        bottomStartMs: bs.t,
        bottomEndMs: be.t,
        ascentEndMs: ae.t,
        travelDown: down,
        travelUp: up,
        risingTravel: be.v - ae.v,
        peakRisingSpeed: peak,
        startSeen,
        endSeen,
        run,
      });
    }
  }
  return reps;
}

export type FrameLookup = (t: number) => MotionFrame | null;
