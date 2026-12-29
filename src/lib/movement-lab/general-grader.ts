/**
 * Movement Lab: a general grader for any movement.
 *
 * It reads only the pose frames the on-device extractor already makes and
 * works out a few measures that make sense for almost any movement: how far
 * the busiest joint travelled, how steady the repeats were, how even the two
 * sides were, how many repeats, how fast the quickest body point went, how
 * high the hips rose, and how long the body held still. An idea from the
 * deck says which measures count and what earns full marks.
 *
 * This is a provisional game grade for exploring movement. It is not the
 * validated Vanta grade, uses no fault rules or movement contracts, and is
 * never saved to the athlete's record. Every value is 2D, what the camera
 * sees. A measure that can't be read is left out and says why; nothing is
 * guessed.
 */

import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { angleAt, centrePoint, seenPoint, toPx, type PxPoint, type VideoSize } from "@/lib/rep-analysis/rep-geometry";
import {
  MEASURE_FIXES,
  MEASURE_LABELS,
  MEASURE_STRENGTHS,
  targetsFor,
  type MeasureId,
  type MovementIdea,
} from "@/lib/movement-lab/challenges";

/** Below this share of tracked frames the clip is not graded. */
export const MIN_TRACKED_SHARE = 0.6;
/** Fewer tracked frames than this is too short to grade. */
export const MIN_TRACKED_FRAMES = 12;
/** Neighbouring frames further apart than this are not compared for speed or stillness. */
export const MAX_STEP_GAP_MS = 250;
/** A joint that moved less than this is treated as not repeating. */
export const MIN_REP_RANGE_DEG = 15;
/** Body speed below this (body lengths per second) counts as still. */
export const STILL_SPEED = 0.15;

export type MovementGrade = "S" | "A" | "B" | "C" | "D";
export type MovementTier = "Elite" | "Gold" | "Silver" | "Bronze" | "Rookie";

export interface MeasureResult {
  id: MeasureId;
  label: string;
  /** Raw value in the measure's own unit, or null when not read. */
  value: number | null;
  /** Value for people, e.g. "92°". */
  display: string;
  /** 0 to 100, or null when not read. */
  score: number | null;
  weight: number;
  /** Why it wasn't read. */
  reason?: string;
}

export interface MovementGradeResult {
  graded: boolean;
  /** Why the clip wasn't graded. */
  reason?: string;
  score: number | null;
  grade: MovementGrade | null;
  tier: MovementTier | null;
  measures: MeasureResult[];
  strength: { id: MeasureId; text: string } | null;
  fix: { id: MeasureId; text: string } | null;
  trackedShare: number;
  trackedFrames: number;
  durationMs: number;
  /** The joint that moved most, e.g. "Right knee". */
  driverLabel: string | null;
  reps: number;
}

interface JointDef {
  id: string;
  label: string;
  points: readonly [string, string, string];
}

/** Joint angles read for every clip. Pairs are left/right of the same joint. */
const JOINTS: readonly JointDef[] = [
  { id: "left_knee", label: "Left knee", points: ["left_hip", "left_knee", "left_ankle"] },
  { id: "right_knee", label: "Right knee", points: ["right_hip", "right_knee", "right_ankle"] },
  { id: "left_hip", label: "Left hip", points: ["left_shoulder", "left_hip", "left_knee"] },
  { id: "right_hip", label: "Right hip", points: ["right_shoulder", "right_hip", "right_knee"] },
  { id: "left_elbow", label: "Left elbow", points: ["left_shoulder", "left_elbow", "left_wrist"] },
  { id: "right_elbow", label: "Right elbow", points: ["right_shoulder", "right_elbow", "right_wrist"] },
  { id: "left_shoulder", label: "Left shoulder", points: ["left_elbow", "left_shoulder", "left_hip"] },
  { id: "right_shoulder", label: "Right shoulder", points: ["right_elbow", "right_shoulder", "right_hip"] },
];

const SPEED_POINTS = [
  "left_wrist",
  "right_wrist",
  "left_elbow",
  "right_elbow",
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle",
] as const;

interface Sample {
  t: number;
  v: number;
}

function mirrorId(id: string): string {
  return id.startsWith("left_") ? id.replace("left_", "right_") : id.replace("right_", "left_");
}

function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function px(frame: LandmarkFrame, name: string, size: VideoSize): PxPoint | null {
  const p = seenPoint(frame, name);
  return p ? toPx(p, size) : null;
}

function centrePx(frame: LandmarkFrame, names: readonly string[], size: VideoSize): PxPoint | null {
  const p = centrePoint(frame, names);
  return p ? toPx(p, size) : null;
}

function isTracked(frame: LandmarkFrame): boolean {
  const core =
    centrePoint(frame, ["left_shoulder", "right_shoulder"]) != null &&
    centrePoint(frame, ["left_hip", "right_hip"]) != null;
  return core && (seenPoint(frame, "left_knee") != null || seenPoint(frame, "right_knee") != null);
}

/** Shoulder centre to ankle centre, or twice shoulder to hip when the feet are out of frame. */
function bodyLength(frames: readonly LandmarkFrame[], size: VideoSize): number | null {
  const full: number[] = [];
  const torso: number[] = [];
  for (const f of frames) {
    const sh = centrePx(f, ["left_shoulder", "right_shoulder"], size);
    if (!sh) continue;
    const an = centrePx(f, ["left_ankle", "right_ankle"], size);
    if (an) full.push(Math.hypot(an.x - sh.x, an.y - sh.y));
    const hp = centrePx(f, ["left_hip", "right_hip"], size);
    if (hp) torso.push(Math.hypot(hp.x - sh.x, hp.y - sh.y) * 2);
  }
  const pick = full.length >= 3 ? full : torso;
  if (pick.length === 0) return null;
  const len = quantile(pick, 0.5);
  return len > 0 ? len : null;
}

function jointSeries(frames: readonly LandmarkFrame[], joint: JointDef, size: VideoSize): Sample[] {
  const out: Sample[] = [];
  for (const f of frames) {
    const [a, b, c] = joint.points.map((n) => px(f, n, size));
    if (!a || !b || !c) continue;
    const v = angleAt(a, b, c);
    if (v != null) out.push({ t: f.timestampMs, v });
  }
  return out;
}

function rangeOf(series: readonly Sample[]): number | null {
  if (series.length < 5) return null;
  const values = series.map((s) => s.v);
  return quantile(values, 0.95) - quantile(values, 0.05);
}

/** Three-point moving average, to steady the repeat counter. */
function smooth(series: readonly Sample[]): Sample[] {
  return series.map((s, i) => {
    const a = series[Math.max(0, i - 1)]!;
    const c = series[Math.min(series.length - 1, i + 1)]!;
    return { t: s.t, v: (a.v + s.v + c.v) / 3 };
  });
}

/**
 * Times the joint closed into the bottom of a repeat, with hysteresis so
 * tracking noise doesn't count. A repeat is counted when the joint goes from
 * the top band into the bottom band.
 */
export function repeatEvents(series: readonly Sample[]): number[] {
  const range = rangeOf(series);
  if (range == null || range < MIN_REP_RANGE_DEG) return [];
  const values = series.map((s) => s.v);
  const low = quantile(values, 0.05) + range * 0.3;
  const high = quantile(values, 0.95) - range * 0.3;
  const events: number[] = [];
  let state: "high" | "low" | null = null;
  for (const s of smooth(series)) {
    if (s.v >= high) state = "high";
    else if (s.v <= low) {
      if (state === "high") events.push(s.t);
      state = "low";
    }
  }
  return events;
}

function durations(events: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < events.length; i++) out.push(events[i]! - events[i - 1]!);
  return out;
}

/** Whether two sides take turns (lunges, skaters, high knees) rather than move together. */
function alternates(a: readonly number[], b: readonly number[]): boolean {
  if (a.length < 2 || b.length < 2 || Math.abs(a.length - b.length) > 1) return false;
  const cycle = quantile(durations(a), 0.5);
  if (!(cycle > 0)) return false;
  const nearest = b.map((t) => Math.min(...a.map((u) => Math.abs(u - t))));
  return quantile(nearest, 0.5) > cycle * 0.25;
}

/** Fastest body point: each point's second-fastest two-step speed, so one glitch can't win. */
function peakSpeed(frames: readonly LandmarkFrame[], size: VideoSize, body: number): number | null {
  const tracks: (readonly string[])[] = [...SPEED_POINTS.map((p) => [p]), ["left_hip", "right_hip"]];
  let best: number | null = null;
  for (const names of tracks) {
    const pts: { t: number; p: PxPoint }[] = [];
    for (const f of frames) {
      const p = names.length === 1 ? px(f, names[0]!, size) : centrePx(f, names, size);
      if (p) pts.push({ t: f.timestampMs, p });
    }
    const speeds: number[] = [];
    for (let i = 2; i < pts.length; i++) {
      const a = pts[i - 2]!;
      const b = pts[i]!;
      const dt = b.t - a.t;
      if (dt <= 0 || dt > MAX_STEP_GAP_MS * 2) continue;
      speeds.push(Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y) / body / (dt / 1000));
    }
    if (speeds.length < 2) continue;
    speeds.sort((x, y) => y - x);
    const second = speeds[1]!;
    if (best == null || second > best) best = second;
  }
  return best;
}

/** Hips above where they started, as a share of body length. */
function hipLift(frames: readonly LandmarkFrame[], size: VideoSize, body: number): number | null {
  const ys: number[] = [];
  for (const f of frames) {
    const hp = centrePx(f, ["left_hip", "right_hip"], size);
    if (hp) ys.push(hp.y);
  }
  if (ys.length < 8) return null;
  const start = ys.slice(0, Math.max(3, Math.floor(ys.length * 0.25)));
  const baseline = quantile(start, 0.5);
  const top = Math.min(...ys);
  return Math.max(0, (baseline - top) / body);
}

/** Longest stretch, in seconds, where hips and shoulders both stayed still. */
function longestHold(frames: readonly LandmarkFrame[], size: VideoSize, body: number): number {
  let best = 0;
  let runStart: number | null = null;
  let prev: { t: number; hip: PxPoint; sh: PxPoint } | null = null;
  for (const f of frames) {
    const hip = centrePx(f, ["left_hip", "right_hip"], size);
    const sh = centrePx(f, ["left_shoulder", "right_shoulder"], size);
    if (!hip || !sh) {
      prev = null;
      runStart = null;
      continue;
    }
    const cur = { t: f.timestampMs, hip, sh };
    if (prev) {
      const dt = cur.t - prev.t;
      const ok =
        dt > 0 &&
        dt <= MAX_STEP_GAP_MS &&
        Math.hypot(hip.x - prev.hip.x, hip.y - prev.hip.y) / body / (dt / 1000) < STILL_SPEED &&
        Math.hypot(sh.x - prev.sh.x, sh.y - prev.sh.y) / body / (dt / 1000) < STILL_SPEED;
      if (ok) {
        if (runStart == null) runStart = prev.t;
        best = Math.max(best, (cur.t - runStart) / 1000);
      } else {
        runStart = null;
      }
    }
    prev = cur;
  }
  return best;
}

export function gradeLetter(score: number): MovementGrade {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  return "D";
}

export function tierFor(score: number): MovementTier {
  if (score >= 90) return "Elite";
  if (score >= 80) return "Gold";
  if (score >= 70) return "Silver";
  if (score >= 55) return "Bronze";
  return "Rookie";
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function notGraded(reason: string, base: Partial<MovementGradeResult>): MovementGradeResult {
  return {
    graded: false,
    reason,
    score: null,
    grade: null,
    tier: null,
    measures: [],
    strength: null,
    fix: null,
    trackedShare: 0,
    trackedFrames: 0,
    durationMs: 0,
    driverLabel: null,
    reps: 0,
    ...base,
  };
}

export function gradeMovement(options: {
  idea: MovementIdea;
  frames: readonly LandmarkFrame[];
  videoSize: VideoSize | null;
}): MovementGradeResult {
  const { idea } = options;
  const frames = [...options.frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const size = options.videoSize ?? { width: 1, height: 1 };
  const durationMs = frames.length > 1 ? frames[frames.length - 1]!.timestampMs - frames[0]!.timestampMs : 0;
  const tracked = frames.filter(isTracked);
  const trackedShare = frames.length ? tracked.length / frames.length : 0;
  const base = { trackedShare, trackedFrames: tracked.length, durationMs };

  if (tracked.length < MIN_TRACKED_FRAMES) {
    return notGraded("The clip is too short, or the body was in view too briefly. Film a few seconds with your whole body in frame.", base);
  }
  if (trackedShare < MIN_TRACKED_SHARE) {
    return notGraded("Your body was out of view for much of the clip. Step back so head to feet stay in frame.", base);
  }
  const body = bodyLength(tracked, size);
  if (body == null) {
    return notGraded("Vanta couldn't size the body in this clip. Film with shoulders and hips clearly in view.", base);
  }

  const targets = targetsFor(idea);

  // Busiest joint and its other side.
  const ranges = JOINTS.map((j) => {
    const series = jointSeries(tracked, j, size);
    return { joint: j, series, range: rangeOf(series) };
  });
  const byId = new Map(ranges.map((r) => [r.joint.id, r]));
  const driver = ranges
    .filter((r) => r.range != null)
    .sort((a, b) => (b.range ?? 0) - (a.range ?? 0))[0] ?? null;
  const mirror = driver ? byId.get(mirrorId(driver.joint.id)) ?? null : null;

  const driverEvents = driver ? repeatEvents(driver.series) : [];
  const mirrorEvents = mirror ? repeatEvents(mirror.series) : [];
  const alternating = alternates(driverEvents, mirrorEvents);
  const events = alternating ? [...driverEvents, ...mirrorEvents].sort((a, b) => a - b) : driverEvents;
  const reps = events.length;

  const measures: MeasureResult[] = [];
  const add = (id: MeasureId, value: number | null, display: string, score: number | null, reason?: string) => {
    const weight = idea.weights[id] ?? 0;
    if (weight <= 0) return;
    measures.push({
      id,
      label: MEASURE_LABELS[id],
      value,
      display: value == null ? "Not read" : display,
      score: score == null ? null : Math.round(clamp01(score / 100) * 100),
      weight,
      ...(value == null && reason ? { reason } : {}),
    });
  };

  // Range: the busiest joint's travel.
  const rangeDeg = driver?.range ?? null;
  add(
    "range",
    rangeDeg == null ? null : Math.round(rangeDeg),
    `${Math.round(rangeDeg ?? 0)}° at the ${driver?.joint.label.toLowerCase() ?? "joint"}`,
    rangeDeg == null ? null : (rangeDeg / targets.rangeDeg) * 100,
    "No joint was seen clearly enough to measure."
  );

  // Rhythm: how much the time between repeats varies.
  const gaps = durations(events);
  let rhythmCv: number | null = null;
  if (gaps.length >= 3) {
    const mean = gaps.reduce((s, v) => s + v, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((s, v) => s + (v - mean) ** 2, 0) / gaps.length);
    rhythmCv = mean > 0 ? sd / mean : null;
  }
  add(
    "rhythm",
    rhythmCv == null ? null : round1(rhythmCv * 100),
    `Varies ${Math.round((rhythmCv ?? 0) * 100)}% rep to rep`,
    rhythmCv == null ? null : (1 - rhythmCv / 0.35) * 100,
    "Needs at least four repeats to judge rhythm."
  );

  // Balance: the busiest joint against the same joint on the other side.
  let symmetry: number | null = null;
  if (driver?.range != null && mirror?.range != null && Math.max(driver.range, mirror.range) > 0) {
    symmetry = Math.min(driver.range, mirror.range) / Math.max(driver.range, mirror.range);
  }
  add(
    "symmetry",
    symmetry == null ? null : Math.round(symmetry * 100),
    `${Math.round((symmetry ?? 0) * 100)}% match`,
    symmetry == null ? null : ((symmetry - 0.6) / 0.4) * 100,
    "Both sides weren't in view. Try a front view."
  );

  add("volume", reps, `${reps} ${reps === 1 ? "rep" : "reps"}`, (reps / targets.reps) * 100);

  const speed = peakSpeed(tracked, size, body);
  add(
    "speed",
    speed == null ? null : round1(speed),
    `${round1(speed ?? 0)} body lengths a second`,
    speed == null ? null : (speed / targets.speedBodyPerSec) * 100,
    "Hands, knees and feet weren't tracked closely enough."
  );

  const lift = hipLift(tracked, size, body);
  add(
    "lift",
    lift == null ? null : Math.round(lift * 100),
    `Hips up ${Math.round((lift ?? 0) * 100)}% of body length`,
    lift == null ? null : (lift / targets.liftShare) * 100,
    "Start the clip standing still so Vanta can see where the hips start."
  );

  const hold = longestHold(tracked, size, body);
  add("stillness", round1(hold), `${round1(hold)} s held still`, (hold / targets.holdSec) * 100);

  const read = measures.filter((m) => m.score != null);
  if (read.length === 0) {
    return notGraded("None of this idea's measures could be read from the clip. Try the suggested camera view.", {
      ...base,
      measures,
      driverLabel: driver?.joint.label ?? null,
      reps,
    });
  }
  const totalWeight = read.reduce((s, m) => s + m.weight, 0);
  const score = Math.round(read.reduce((s, m) => s + (m.score ?? 0) * m.weight, 0) / totalWeight);
  const ordered = [...read].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const top = ordered[0]!;
  const bottom = ordered[ordered.length - 1]!;

  return {
    graded: true,
    score,
    grade: gradeLetter(score),
    tier: tierFor(score),
    measures,
    strength: { id: top.id, text: MEASURE_STRENGTHS[top.id] },
    fix: read.length > 1 && (bottom.score ?? 0) < 100 ? { id: bottom.id, text: MEASURE_FIXES[bottom.id] } : null,
    ...base,
    driverLabel: driver?.joint.label ?? null,
    reps,
  };
}
