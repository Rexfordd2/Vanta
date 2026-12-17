/**
 * Event detection on real frame timestamps: movement onset, estimated foot contacts,
 * airborne spans (takeoff and landing), settling, direction changes and stops.
 *
 * An event between two observed frames is placed midway between them, with ± half
 * their spacing as its timing uncertainty. An event whose boundary falls on a gap or the
 * clip edge is reported as not observed rather than guessed.
 */

import type { MotionFrame } from "@/lib/motion-capture/types";
import { footLowPoint, hipCentre, point, type Side } from "./body";
import { seriesOf, toBl, type MeasureContext } from "./context";
import { differentiateRun, median, smoothRun, splitRuns, type Run, type Sample } from "./series";

export interface TimedPoint {
  t: number;
  plusMinus: number;
}

const between = (a: Sample, b: Sample): TimedPoint => ({ t: (a.t + b.t) / 2, plusMinus: (b.t - a.t) / 2 });

/** Feet are often partly hidden; their positions are still usable at a lower visibility. */
export const FOOT_MIN_VISIBILITY = 0.3;

// ── Onset ────────────────────────────────────────────────────────────────────

export const ONSET = {
  baselineMs: 300,
  /** A coarse stretch of the capture plan may need a longer window to hold three samples. */
  maxBaselineMs: 700,
  minBaselineSamples: 3,
  stillBl: 0.02,
  moveBl: 0.05,
  persistSamples: 2,
  /** A move this far from the hold is no longer jitter. */
  clearBl: 0.15,
  maxStillBandBl: 0.1,
  departBl: 0.5,
  departWithinMs: 1000,
  noReturnMs: 700,
  returnBl: 0.25,
  medianHalf: 2,
  swapWindowMs: 1000,
  swapJumpBl: 0.4,
} as const;

export type OnsetResult =
  | { ok: true; onset: TimedPoint; baseline: { x: number; y: number }; direction: 1 | -1; baselineEndMs: number; firstMoveMs: number }
  | { ok: false; reason: "no_still_start" | "event_not_observed" | "too_few_frames"; detail: string };

/** Hip-centre position in body lengths. */
export function hipSeries(ctx: MeasureContext) {
  const xs = seriesOf(ctx, (f) => {
    const h = hipCentre(f, ctx.size);
    return h ? toBl(ctx, h.x) : null;
  });
  const ys = seriesOf(ctx, (f) => {
    const h = hipCentre(f, ctx.size);
    return h ? toBl(ctx, h.y) : null;
  });
  return { x: xs, y: ys };
}

/**
 * The start is the movement that takes the athlete away: the hip leaves a still hold of at
 * least 0.3 s and goes at least 0.5 bl from it within a second, without coming back within
 * 0.25 bl in the 0.7 s after it first moves. That passes over what isn't a start: a sprinter
 * rising from "on your marks" to "set" (a shorter move that stops), and the model jumping to
 * another runner for a few frames (it comes back). Before the search the hip track gets a
 * five-sample running median, which removes such jumps of one or two frames without moving
 * a steady start. "Still" allows for the track's own jitter: three times the hold's median
 * wobble, at least 0.03 bl and at most 0.1 bl, and the two halves of the hold may not drift
 * more than 0.03 bl apart. The move counts once the hip is 0.15 bl from the hold (or the
 * still band plus 0.05 bl) and stays there for two more frames; it is then measured from the
 * latest still hold before it, and onset is placed between that hold's last still frame and
 * the next. Where the raw hip jumps 0.4 bl between frames twice or more around the start, the
 * tracking is switching between people and the start isn't timed.
 */
export function detectOnset(ctx: MeasureContext): OnsetResult {
  if (!ctx.bodyLengthPx) return { ok: false, reason: "too_few_frames", detail: "Body length couldn't be measured." };
  const pts: Array<{ t: number; x: number; y: number }> = [];
  for (const f of ctx.frames) {
    const h = hipCentre(f, ctx.size);
    if (h) pts.push({ t: f.timestampMs, x: toBl(ctx, h.x), y: toBl(ctx, h.y) });
  }
  let swapping = false;
  for (const r of splitRuns(pts.map((p) => ({ t: p.t, v: 0 })), ctx.gapLimitMs)) {
    const times = new Set(r.map((s) => s.t));
    const raw = pts.filter((p) => times.has(p.t));
    const found = findStart(medianTrack(raw, ONSET.medianHalf), raw);
    if (found === "swapping") swapping = true;
    else if (found) return found;
  }
  // Several big frame-to-frame jumps early on: the tracking is switching between people.
  const early = pts.filter((p, i) => i > 0 && p.t - pts[0]!.t <= ONSET.swapWindowMs * 1.5 && Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y) > ONSET.swapJumpBl);
  if (swapping || early.length >= 3) {
    return { ok: false, reason: "event_not_observed", detail: "More than one person is in the picture and the body tracking kept switching between them, so the start can't be timed." };
  }
  return whyNoOnset(ctx, pts);
}

function medianTrack(run: Array<{ t: number; x: number; y: number }>, half: number) {
  return run.map((p, i) => {
    const w = run.slice(Math.max(0, i - half), i + half + 1);
    return { t: p.t, x: median(w.map((q) => q.x))!, y: median(w.map((q) => q.y))! };
  });
}

type Track = Array<{ t: number; x: number; y: number }>;

/** The still hold ending at sample e, or null when the hip isn't still there. */
function holdAt(run: Track, e: number) {
  // The 0.3 s up to e, widened to three samples where the plan sampled coarsely.
  let a = e;
  while (a > 0 && (run[e]!.t - run[a - 1]!.t <= ONSET.baselineMs || e - a + 1 < ONSET.minBaselineSamples) && run[e]!.t - run[a - 1]!.t <= ONSET.maxBaselineMs) a--;
  const hold = run.slice(a, e + 1);
  if (hold.length < ONSET.minBaselineSamples || run[e]!.t - run[a]!.t < ONSET.baselineMs * 0.8) return null;
  const bx = median(hold.map((p) => p.x))!;
  const by = median(hold.map((p) => p.y))!;
  const dev = (p: { x: number; y: number }) => Math.hypot(p.x - bx, p.y - by);
  const band = Math.min(ONSET.maxStillBandBl, Math.max(ONSET.stillBl * 1.5, 3 * median(hold.map(dev))!));
  if (hold.some((p) => dev(p) > band)) return null;
  // Jitter can be wide, but a hold doesn't drift: its two halves sit within 0.03 bl.
  const mid = Math.floor(hold.length / 2);
  const h1 = hold.slice(0, mid), h2 = hold.slice(hold.length - mid);
  const drift = Math.hypot(median(h2.map((p) => p.x))! - median(h1.map((p) => p.x))!, median(h2.map((p) => p.y))! - median(h1.map((p) => p.y))!);
  if (drift > ONSET.stillBl * 1.5) return null;
  // A move this far from the hold, held for two more frames, is no longer jitter.
  const moveThr = Math.max(ONSET.clearBl, band + ONSET.moveBl);
  const clear = (k: number) => {
    for (let j = 0; j <= ONSET.persistSamples; j++) if (!run[k + j] || dev(run[k + j]!) <= moveThr) return false;
    return true;
  };
  return { bx, by, band, dev, clear };
}

function findStart(run: Track, raw: Track): OnsetResult | "swapping" | null {
  let swapping = false;
  for (let e = ONSET.minBaselineSamples - 1; e + 1 + ONSET.persistSamples < run.length; e++) {
    const hold = holdAt(run, e);
    if (!hold) continue;
    let k = e + 1;
    while (k + ONSET.persistSamples < run.length && !hold.clear(k)) k++;
    if (k + ONSET.persistSamples >= run.length) continue;
    const tk = run[k]!.t;
    const after = run.slice(k);
    // It has to take the athlete away: 0.5 bl within a second, and once 0.25 bl out, no
    // return within 0.25 bl of the hold in the 0.7 s after the first move.
    if (!after.some((p) => p.t - tk <= ONSET.departWithinMs && hold.dev(p) >= ONSET.departBl)) continue;
    const firstFar = after.findIndex((p) => hold.dev(p) >= ONSET.returnBl);
    if (after.slice(firstFar).some((p) => p.t - tk <= ONSET.noReturnMs && hold.dev(p) < ONSET.returnBl)) continue;
    // Measure from the latest still hold before the move, so a slow settle earlier on
    // doesn't pull the onset back.
    let he = e;
    let h = hold;
    for (let e2 = k - 1; e2 > e; e2--) {
      const h2 = holdAt(run, e2);
      if (h2 && h2.clear(k)) {
        he = e2;
        h = h2;
        break;
      }
    }
    let s = k - 1;
    while (s > he && h.dev(run[s]!) > h.band) s--;
    const still = run[s]!;
    // The tracking switched between people around here: the hip jumped 0.4 bl from one
    // frame to the next more than once in the second before the move or just after it.
    const jumps = raw.filter((p, i) => i > 0 && p.t >= still.t - ONSET.swapWindowMs && p.t <= tk + ONSET.baselineMs && Math.hypot(p.x - raw[i - 1]!.x, p.y - raw[i - 1]!.y) > ONSET.swapJumpBl);
    if (jumps.length >= 2) {
      swapping = true;
      e = k;
      continue;
    }
    return {
      ok: true,
      onset: between({ t: still.t, v: 0 }, { t: run[s + 1]!.t, v: 0 }),
      baseline: { x: h.bx, y: h.by },
      direction: run[k]!.x - h.bx >= 0 ? 1 : -1,
      baselineEndMs: run[e]!.t,
      firstMoveMs: tk,
    };
  }
  return swapping ? "swapping" : null;
}

/** Why no start was found, from the first run as before. */
function whyNoOnset(ctx: MeasureContext, pts: Array<{ t: number; x: number; y: number }>): OnsetResult {
  const runs = splitRuns(pts.map((p) => ({ t: p.t, v: 0 })), ctx.gapLimitMs);
  const first = runs[0];
  if (!first || first.length < ONSET.minBaselineSamples) return { ok: false, reason: "too_few_frames", detail: "Too few frames at the start." };
  const runTimes = new Set(first.map((s) => s.t));
  const run = pts.filter((p) => runTimes.has(p.t));
  const t0 = run[0]!.t;
  const base = run.filter((p) => p.t - t0 <= ONSET.baselineMs);
  if (base.length < ONSET.minBaselineSamples || base[base.length - 1]!.t - t0 < ONSET.baselineMs * 0.8) {
    return { ok: false, reason: "no_still_start", detail: "The clip doesn't show 0.3 s of the athlete standing still before moving." };
  }
  const bx = median(base.map((p) => p.x))!;
  const by = median(base.map((p) => p.y))!;
  const dev = (p: { x: number; y: number }) => Math.hypot(p.x - bx, p.y - by);
  if (base.some((p) => dev(p) > ONSET.stillBl * 1.5)) {
    return { ok: false, reason: "no_still_start", detail: "The athlete was already moving at the start of the clip." };
  }
  return { ok: false, reason: "event_not_observed", detail: "No clear start: the athlete never left a still position and kept going." };
}

// ── Foot contacts (estimates) ────────────────────────────────────────────────

export const CONTACT = { groundBandBl: 0.05, maxFootSpeedBlPerS: 0.8, minSamples: 2, minRateHz: 25 } as const;

export interface Contact {
  side: Side;
  start: TimedPoint | null;
  end: TimedPoint | null;
  firstMs: number;
  lastMs: number;
  x: number;
}

function quantile(values: number[], q: number): number | null {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))]!;
}

/**
 * A foot is in contact when its lowest visible point (ankle, heel or toe) is within
 * 0.05 bl of that foot's ground level and moving less than 0.8 bl/s sideways in the
 * picture. Ground level is the 90th percentile of the foot's height in the clip, so a
 * fixed camera is assumed. Contacts are estimates.
 */
export function detectContacts(ctx: MeasureContext, side: Side): { contacts: Contact[]; visibleShare: number } {
  if (!ctx.bodyLengthPx) return { contacts: [], visibleShare: 0 };
  const pts: Array<{ t: number; x: number; y: number }> = [];
  for (const f of ctx.frames) {
    const p = footLowPointLoose(f, side, ctx);
    if (p) pts.push({ t: f.timestampMs, x: toBl(ctx, p.x), y: toBl(ctx, p.y) });
  }
  const visibleShare = ctx.frames.length ? pts.length / ctx.frames.length : 0;
  const ground = quantile(pts.map((p) => p.y), 0.9);
  if (ground == null) return { contacts: [], visibleShare };
  const contacts: Contact[] = [];
  for (const xrun of splitRuns(pts.map((p) => ({ t: p.t, v: p.x })), ctx.gapLimitMs)) {
    const vx = differentiateRun(xrun);
    const yOf = new Map(pts.map((p) => [p.t, p.y]));
    const flags = xrun.map((s, i) => (yOf.get(s.t)! >= ground - CONTACT.groundBandBl) && Math.abs(vx[i]?.v ?? Infinity) <= CONTACT.maxFootSpeedBlPerS);
    let i = 0;
    while (i < xrun.length) {
      if (!flags[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < xrun.length && flags[j + 1]) j++;
      if (j - i + 1 >= CONTACT.minSamples) {
        contacts.push({
          side,
          start: i > 0 ? between(xrun[i - 1]!, xrun[i]!) : null,
          end: j < xrun.length - 1 ? between(xrun[j]!, xrun[j + 1]!) : null,
          firstMs: xrun[i]!.t,
          lastMs: xrun[j]!.t,
          x: median(xrun.slice(i, j + 1).map((s) => s.v))!,
        });
      }
      i = j + 1;
    }
  }
  return { contacts, visibleShare };
}

function footLowPointLoose(f: MotionFrame, side: Side, ctx: MeasureContext) {
  const pts = ["ankle", "heel", "foot_index"]
    .map((n) => point(f, `${side}_${n}`, ctx.size, FOOT_MIN_VISIBILITY))
    .filter((p): p is NonNullable<typeof p> => p != null);
  if (!pts.length) return null;
  return pts.reduce((a, b) => (b.y > a.y ? b : a));
}

// ── Airborne spans ───────────────────────────────────────────────────────────

export const AIRBORNE = { liftBl: 0.04, nearGroundBl: 0.015, minSamples: 2, bridgeMs: 300 } as const;

/**
 * A jump needs a real flight, not a running stride or a frame of tracking jitter:
 * 150 ms of flight is roughly a 3 cm rise of the centre of mass. Shorter airborne
 * spans still count for gait (flight time while running) but not as jumps or landings.
 * Both the takeoff and the touchdown must be seen: a span that starts or ends at the
 * edge of the usable footage (the athlete entering the frame, a gap) is not a jump.
 * The hip must also rise at least 0.02 bl above both its takeoff and landing heights.
 */
export const JUMP = { minFlightMs: 150, minHipRiseBl: 0.02 } as const;

export function jumpSpans(ctx: MeasureContext): Airborne[] {
  const hip = hipSeries(ctx).y.samples;
  const hipAt = (t: number) => hip.find((s) => s.t === t)?.v ?? null;
  return detectAirborne(ctx).spans.filter((s) => {
    if (s.takeoff == null || s.landing == null || s.lastGroundMs == null || s.firstGroundMs == null) return false;
    if (s.landing.t - s.takeoff.t < JUMP.minFlightMs) return false;
    // The body has to go up, not only the feet: in flight the hip rises above where it
    // was at takeoff and comes back down by landing. Feet that only look raised (a heel
    // lift, a tilted ground line as the athlete moves across the frame) fail this.
    const before = hipAt(s.lastGroundMs);
    const after = hipAt(s.firstGroundMs);
    const inAir = hip.filter((h) => h.t >= s.firstAirMs && h.t <= s.lastAirMs).map((h) => h.v);
    if (before == null || after == null || !inAir.length) return false;
    const apex = Math.min(...inAir); // image y grows downwards
    return Math.min(before, after) - apex >= JUMP.minHipRiseBl;
  });
}

export interface Airborne {
  takeoff: TimedPoint | null;
  landing: TimedPoint | null;
  /** Last ground frame before the span, and first ground frame after it. */
  lastGroundMs: number | null;
  firstGroundMs: number | null;
  firstAirMs: number;
  lastAirMs: number;
  /** Share of the span's frames where both feet were visible (vs one). */
  bothFeetShare: number;
}

/**
 * Airborne when every visible foot is more than 0.04 bl above the standing foot level
 * (90th percentile of the lower foot's height) for at least two frames in a row.
 */
export function detectAirborne(ctx: MeasureContext): { spans: Airborne[]; groundBl: number | null } {
  if (!ctx.bodyLengthPx) return { spans: [], groundBl: null };
  const pts: Array<{ t: number; y: number; both: boolean }> = [];
  for (const f of ctx.frames) {
    const l = footLowPointLoose(f, "left", ctx);
    const r = footLowPointLoose(f, "right", ctx);
    const feet = [l, r].filter((p): p is NonNullable<typeof p> => p != null);
    if (!feet.length) continue;
    pts.push({ t: f.timestampMs, y: toBl(ctx, Math.max(...feet.map((p) => p.y))), both: feet.length === 2 });
  }
  const ground = quantile(pts.map((p) => p.y), 0.9);
  if (ground == null) return { spans: [], groundBl: null };
  // Standing level near each frame: a low or tilted camera, or an athlete who drifts
  // towards or away from it, moves the feet up and down the picture by more than the
  // 0.04 bl lift, so one level for the whole clip can read standing as flight.
  const levelAt = localGround(pts);
  const both = new Map(pts.map((p) => [p.t, p.both]));
  const spans: Airborne[] = [];
  for (const run of splitRuns(pts.map((p) => ({ t: p.t, v: p.y })), ctx.gapLimitMs)) {
    const g = run.map((s) => levelAt(s.t));
    const air = run.map((s, k) => s.v < g[k]! - AIRBORNE.liftBl);
    let i = 0;
    while (i < run.length) {
      if (!air[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < run.length && air[j + 1]) j++;
      if (j - i + 1 >= AIRBORNE.minSamples) {
        // Detected with a 0.04 bl lift for robustness; the boundaries are then moved out
        // to the last frames with the feet within 0.015 bl of the ground, so the flight
        // time isn't shortened by the detection threshold.
        // The feet only come down towards the ground on the way out of a flight, so a
        // boundary stops where they stop coming down: standing jitter beside a flight
        // is not added to it.
        let a = i;
        while (a > 0 && run[a - 1]!.v < g[a - 1]! - AIRBORNE.nearGroundBl && run[a - 1]!.v >= run[a]!.v) a--;
        let b = j;
        while (b < run.length - 1 && run[b + 1]!.v < g[b + 1]! - AIRBORNE.nearGroundBl && run[b + 1]!.v >= run[b]!.v) b++;
        const span = run.slice(a, b + 1);
        spans.push({
          takeoff: a > 0 ? between(run[a - 1]!, run[a]!) : null,
          landing: b < run.length - 1 ? between(run[b]!, run[b + 1]!) : null,
          lastGroundMs: a > 0 ? run[a - 1]!.t : null,
          firstGroundMs: b < run.length - 1 ? run[b + 1]!.t : null,
          firstAirMs: run[a]!.t,
          lastAirMs: run[b]!.t,
          bothFeetShare: span.filter((s) => both.get(s.t)).length / span.length,
        });
        j = Math.max(j, b);
      }
      i = j + 1;
    }
  }
  // A short hole in the middle of a flight (the head leaving the picture at the top of
  // a jump, a dropped frame) splits it in two: one half with its takeoff seen, the other
  // with its landing seen. The feet were in the air on both sides of the hole, so the
  // halves are one flight.
  const merged: Airborne[] = [];
  for (const s of spans) {
    const prev = merged[merged.length - 1];
    if (prev && prev.landing == null && s.takeoff == null && s.firstAirMs - prev.lastAirMs <= AIRBORNE.bridgeMs) {
      const nPrev = prev.lastAirMs - prev.firstAirMs;
      const nS = s.lastAirMs - s.firstAirMs;
      merged[merged.length - 1] = {
        ...prev,
        landing: s.landing,
        firstGroundMs: s.firstGroundMs,
        lastAirMs: s.lastAirMs,
        bothFeetShare: nPrev + nS > 0 ? (prev.bothFeetShare * nPrev + s.bothFeetShare * nS) / (nPrev + nS) : prev.bothFeetShare,
      };
    } else merged.push(s);
  }
  return { spans: merged, groundBl: ground };
}

/** Half-width of the window that sets the standing foot level around each frame. */
export const GROUND_WINDOW_MS = 750;

/** 90th percentile of the lower foot's height within ±0.75 s of each frame. */
function localGround(pts: Array<{ t: number; y: number }>): (t: number) => number {
  const cache = new Map<number, number>();
  return (t) => {
    let v = cache.get(t);
    if (v == null) {
      v = quantile(pts.filter((p) => Math.abs(p.t - t) <= GROUND_WINDOW_MS).map((p) => p.y), 0.9)!;
      cache.set(t, v);
    }
    return v;
  };
}

// ── Settling ─────────────────────────────────────────────────────────────────

export const SETTLE = { maxSpeedBlPerS: 0.3, holdMs: 400, smoothHalfWindowMs: 60 } as const;

/** First time after `fromMs` that hip speed stays under 0.3 bl/s for 0.4 s, within one run. */
export function detectSettled(ctx: MeasureContext, fromMs: number): TimedPoint | null {
  const speed = hipSpeedRuns(ctx);
  for (const run of speed) {
    let startIdx = -1;
    for (let i = 0; i < run.length; i++) {
      const s = run[i]!;
      if (s.t < fromMs) continue;
      if (s.v <= SETTLE.maxSpeedBlPerS) {
        if (startIdx < 0) startIdx = i;
        if (s.t - run[startIdx]!.t >= SETTLE.holdMs) {
          const a = run[startIdx]!;
          const prev = run[startIdx - 1];
          return prev && prev.t >= fromMs ? between(prev, a) : { t: a.t, plusMinus: 0 };
        }
      } else startIdx = -1;
    }
  }
  return null;
}

/** Smoothed 2-D hip speed (bl/s) per gap-free run. */
export function hipSpeedRuns(ctx: MeasureContext, halfWindowMs: number = SETTLE.smoothHalfWindowMs): Run[] {
  const { x, y } = hipSeries(ctx);
  const yAt = new Map(y.samples.map((s) => [s.t, s.v]));
  const out: Run[] = [];
  for (const xr of x.runs) {
    const pairs = xr.filter((s) => yAt.has(s.t));
    if (pairs.length < 2) continue;
    const sx = smoothRun(pairs, halfWindowMs);
    const sy = smoothRun(pairs.map((s) => ({ t: s.t, v: yAt.get(s.t)! })), halfWindowMs);
    const vx = differentiateRun(sx);
    const vy = differentiateRun(sy);
    out.push(vx.map((s, i) => ({ t: s.t, v: Math.hypot(s.v, vy[i]!.v) })));
  }
  return out;
}

/** Smoothed horizontal hip velocity (bl/s, signed) per run, with smoothed x. */
export function hipVxRuns(ctx: MeasureContext, halfWindowMs = 80): Array<{ x: Run; vx: Run }> {
  return hipSeries(ctx).x.runs.map((r) => {
    const x = smoothRun(r, halfWindowMs);
    return { x, vx: differentiateRun(x) };
  });
}

// ── Direction changes ────────────────────────────────────────────────────────

export const TURN = { moveSpeedBlPerS: 0.5, halfPeakShare: 0.5 } as const;

export interface DirectionChange {
  at: TimedPoint;
  fromDirection: 1 | -1;
  approachPeak: number;
  exitPeak: number;
  turnTime: { startMs: number; endMs: number } | null;
}

export function detectDirectionChanges(ctx: MeasureContext): DirectionChange[] {
  const out: DirectionChange[] = [];
  for (const { x, vx } of hipVxRuns(ctx)) {
    // Moving segments: indices where |vx| ≥ threshold, labelled by sign.
    const segs: Array<{ dir: 1 | -1; i0: number; i1: number }> = [];
    for (let i = 0; i < vx.length; i++) {
      const v = vx[i]!.v;
      if (Math.abs(v) < TURN.moveSpeedBlPerS) continue;
      const dir: 1 | -1 = v > 0 ? 1 : -1;
      const last = segs[segs.length - 1];
      if (last && last.dir === dir) last.i1 = i;
      else segs.push({ dir, i0: i, i1: i });
    }
    for (let k = 0; k + 1 < segs.length; k++) {
      const a = segs[k]!;
      const b = segs[k + 1]!;
      if (a.dir === b.dir) continue;
      // Reversal point: the extreme x between the two moving segments.
      let ti = a.i1;
      for (let i = a.i1; i <= b.i0; i++) {
        if (a.dir === 1 ? x[i]!.v > x[ti]!.v : x[i]!.v < x[ti]!.v) ti = i;
      }
      const prev = x[ti - 1];
      const next = x[ti + 1];
      const pm = Math.max(prev ? (x[ti]!.t - prev.t) / 2 : 0, next ? (next.t - x[ti]!.t) / 2 : 0);
      const aPeak = Math.max(...vx.slice(a.i0, a.i1 + 1).map((s) => Math.abs(s.v)));
      const bPeak = Math.max(...vx.slice(b.i0, b.i1 + 1).map((s) => Math.abs(s.v)));
      let start: number | null = null;
      for (let i = ti; i >= a.i0; i--) if (Math.abs(vx[i]!.v) >= TURN.halfPeakShare * aPeak) { start = vx[i]!.t; break; }
      let end: number | null = null;
      for (let i = ti; i <= b.i1; i++) if (Math.abs(vx[i]!.v) >= TURN.halfPeakShare * bPeak) { end = vx[i]!.t; break; }
      out.push({
        at: { t: x[ti]!.t, plusMinus: pm },
        fromDirection: a.dir,
        approachPeak: aPeak,
        exitPeak: bPeak,
        turnTime: start != null && end != null && end > start ? { startMs: start, endMs: end } : null,
      });
    }
  }
  return out;
}

// ── Stop ─────────────────────────────────────────────────────────────────────

export const STOP = { maxSpeedBlPerS: 0.25, holdMs: 250 } as const;

export interface StopResult {
  peak: { t: number; speed: number; x: number };
  stop: TimedPoint;
  stopX: number;
  direction: 1 | -1;
}

/** Peak horizontal hip speed, then the first time speed stays under 0.25 bl/s for 0.25 s. */
export function detectStop(ctx: MeasureContext): StopResult | null {
  let best: { run: { x: Run; vx: Run }; i: number } | null = null;
  const runs = hipVxRuns(ctx);
  for (const r of runs) for (let i = 0; i < r.vx.length; i++) {
    if (!best || Math.abs(r.vx[i]!.v) > Math.abs(best.run.vx[best.i]!.v)) best = { run: r, i };
  }
  if (!best) return null;
  const { x, vx } = best.run;
  let s0 = -1;
  for (let i = best.i + 1; i < vx.length; i++) {
    if (Math.abs(vx[i]!.v) <= STOP.maxSpeedBlPerS) {
      if (s0 < 0) s0 = i;
      if (vx[i]!.t - vx[s0]!.t >= STOP.holdMs) {
        const a = vx[s0 - 1]!;
        const b = vx[s0]!;
        return {
          peak: { t: vx[best.i]!.t, speed: Math.abs(vx[best.i]!.v), x: x[best.i]!.v },
          stop: between(a, b),
          stopX: x[s0]!.v,
          direction: vx[best.i]!.v >= 0 ? 1 : -1,
        };
      }
    } else s0 = -1;
  }
  return null;
}

export { footLowPoint };
