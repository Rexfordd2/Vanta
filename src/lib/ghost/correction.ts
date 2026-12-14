/**
 * Correction Ghost: the athlete's own pose at the moment a criterion was missed,
 * with exactly one change applied so that criterion reaches its target. Everything
 * else stays as recorded. It is an illustration of one adjustment, not a recorded
 * or predicted movement, and is labelled that way.
 */

import type { MeasurementRecord, MetricValue } from "@/lib/measurement/types";
import type { MeasurementProfile } from "@/lib/measurement/profile-types";
import type { ScoreInputs, V2ScoreResult } from "@/lib/scoring-v2/types";
import { judgeValues } from "@/lib/scoring-v2/score";
import { angleAt, inclinationFromVertical } from "@/lib/measurement/geometry";
import { poseAt, type VisionSource } from "@/lib/vision/source";
import { keyTimestamp } from "@/lib/vision/record-layers";
import { framePoints, HIP_CENTRE, SHOULDER_CENTRE, type Pt } from "./skeleton";

type Pts = Record<string, Pt>;

const LOWER = /hip|knee|ankle|heel|foot_index/;

/** Everything above the hips: trunk, arms and head. */
const isUpper = (n: string) => !LOWER.test(n) && n !== HIP_CENTRE;

function rotate(p: Pt, c: Pt, rad: number): Pt {
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: c.y + dx * Math.sin(rad) + dy * Math.cos(rad) };
}

function withCentres(p: Pts): Pts {
  const out = { ...p };
  const mid = (a: string, b: string) => (p[a] && p[b] ? { x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 } : undefined);
  const hc = mid("left_hip", "right_hip");
  const sc = mid("left_shoulder", "right_shoulder");
  if (hc) out[HIP_CENTRE] = hc;
  if (sc) out[SHOULDER_CENTRE] = sc;
  return out;
}

function betterSide(p: Pts, names: string[]): "left" | "right" | null {
  const has = (s: string) => names.every((n) => p[`${s}_${n}`]);
  return has("left") ? "left" : has("right") ? "right" : null;
}

interface Adjustment {
  /** Words for the one change. */
  change: string;
  measure: (p: Pts) => number | null;
  /** Apply the change with strength `x` (degrees of rotation, or pixels of shift). */
  apply: (p: Pts, x: number) => Pts;
  /** Search range for x. */
  range: [number, number];
}

function rotationAdjustment(change: string, pivot: string, moves: (n: string) => boolean, measure: Adjustment["measure"]): Adjustment {
  return {
    change,
    measure,
    range: [-75, 75],
    apply: (p, deg) => {
      const c = p[pivot];
      if (!c) return p;
      const out: Pts = {};
      for (const [n, v] of Object.entries(p)) out[n] = n !== pivot && moves(n) ? rotate(v, c, (deg * Math.PI) / 180) : v;
      return withCentres(out);
    },
  };
}

/** The one change drawn for each supported metric, or null when no single change makes sense. */
function adjustmentFor(metricId: string, p: Pts, travel: 1 | -1): Adjustment | null {
  switch (metricId) {
    case "trunk_inclination_at_onset_deg":
      return rotationAdjustment("Trunk lean", HIP_CENTRE, isUpper, (q) => (q[HIP_CENTRE] && q[SHOULDER_CENTRE] ? inclinationFromVertical(q[HIP_CENTRE], q[SHOULDER_CENTRE], travel) : null));
    case "shin_angle_at_onset_deg": {
      const s = betterSide(p, ["knee", "ankle"]);
      if (!s) return null;
      const foot = new Set([`${s}_ankle`, `${s}_heel`, `${s}_foot_index`]);
      return rotationAdjustment("Shin angle", `${s}_ankle`, (n) => !foot.has(n), (q) => inclinationFromVertical(q[`${s}_ankle`], q[`${s}_knee`], travel));
    }
    case "thigh_angle_at_bottom_deg": {
      // The engine reads the thigh closest to horizontal; change that leg's thigh.
      const thigh = (q: Pts, s: string) => {
        const hip = q[`${s}_hip`];
        const knee = q[`${s}_knee`];
        if (!hip || !knee) return null;
        const dx = Math.abs(knee.x - hip.x);
        const dy = knee.y - hip.y;
        return dx === 0 && dy === 0 ? null : (Math.atan2(dy, dx) * 180) / Math.PI;
      };
      const sides = (["left", "right"] as const).filter((s) => thigh(p, s) != null);
      if (!sides.length) return null;
      const s = sides.reduce((a, b) => (thigh(p, a)! <= thigh(p, b)! ? a : b));
      const legs = /knee|ankle|heel|foot_index/;
      return rotationAdjustment("Squat depth", `${s}_knee`, (n) => !legs.test(n), (q) => thigh(q, s));
    }
    case "knee_flexion_at_contact_deg": {
      const s = betterSide(p, ["hip", "knee", "ankle"]);
      if (!s) return null;
      const foot = new Set([`${s}_ankle`, `${s}_heel`, `${s}_foot_index`]);
      return rotationAdjustment("Knee bend at touchdown", `${s}_knee`, (n) => foot.has(n), (q) => {
        const a = angleAt(q[`${s}_hip`], q[`${s}_knee`], q[`${s}_ankle`]);
        return a == null ? null : 180 - a;
      });
    }
    case "body_line_min_deg": {
      const s = betterSide(p, ["shoulder", "hip", "ankle"]);
      if (!s) return null;
      const sh = p[`${s}_shoulder`];
      const an = p[`${s}_ankle`];
      const len = Math.hypot(an.x - sh.x, an.y - sh.y);
      if (len === 0) return null;
      // Unit normal to the shoulder–ankle line: hips move straight toward or away from it.
      const nx = -(an.y - sh.y) / len;
      const ny = (an.x - sh.x) / len;
      return {
        change: "Hip height",
        range: [-len / 2, len / 2],
        measure: (q) => angleAt(q[`${s}_shoulder`], q[`${s}_hip`], q[`${s}_ankle`]),
        apply: (q, d) => {
          const out: Pts = { ...q };
          for (const n of ["left_hip", "right_hip"]) if (q[n]) out[n] = { x: q[n].x + nx * d, y: q[n].y + ny * d };
          for (const n of ["left_knee", "right_knee"]) if (q[n]) out[n] = { x: q[n].x + (nx * d) / 2, y: q[n].y + (ny * d) / 2 };
          return withCentres(out);
        },
      };
    }
    default:
      return null;
  }
}

/** Smallest |x| in range with measure(apply(x)) on target, by scanning then bisecting. */
function solve(adj: Adjustment, p: Pts, target: number): number | null {
  const f = (x: number) => {
    const v = adj.measure(adj.apply(p, x));
    return v == null ? null : v - target;
  };
  const steps = 300;
  const [lo, hi] = adj.range;
  let best: number | null = null;
  // Walk outward from zero so the first bracket found is the smallest change.
  const xs: number[] = [0];
  for (let i = 1; i <= steps / 2; i++) xs.push((hi * i) / (steps / 2), (lo * i) / (steps / 2));
  const f0 = f(0);
  if (f0 == null) return null;
  if (Math.abs(f0) < 1e-6) return 0;
  for (let i = 1; i < xs.length; i++) {
    const x = xs[i];
    const prev = i >= 3 ? xs[i - 2] : 0;
    const fx = f(x);
    const fp = f(prev);
    if (fx == null || fp == null) continue;
    if (Math.sign(fx) !== Math.sign(fp)) {
      let a = prev;
      let b = x;
      let fa = fp;
      for (let k = 0; k < 60; k++) {
        const m = (a + b) / 2;
        const fm = f(m);
        if (fm == null) break;
        if (Math.sign(fm) === Math.sign(fa)) {
          a = m;
          fa = fm;
        } else b = m;
      }
      best = (a + b) / 2;
      break;
    }
  }
  return best;
}

export interface CorrectionGhost {
  available: true;
  criterionId: string;
  criterionLabel: string;
  cue: string;
  /** The moment the missed value was read from (athlete media time). */
  tMs: number;
  /** How long either side of tMs the still is shown. */
  holdMs: number;
  /** Ghost joints, normalized athlete video coordinates. */
  points: Record<string, Pt>;
  change: string;
  fromValue: number;
  toValue: number;
  unit: string;
  /** Plain words for the label on the video. */
  caption: string;
}

export type CorrectionGhostResult = CorrectionGhost | { available: false; reason: string };

export const CORRECTION_HOLD_MS = 500;

function feasibleTarget(metricId: string, threshold: number): number {
  // Interior angles can't pass 180°; aim just inside so a solution exists.
  if (metricId === "body_line_min_deg" || metricId === "top_joint_angle_deg") return Math.min(threshold, 178);
  return threshold;
}

export function buildCorrectionGhost(input: { source: VisionSource; record: MeasurementRecord | null; score: V2ScoreResult | null; profile: MeasurementProfile | null; inputs?: ScoreInputs }): CorrectionGhostResult {
  const { source, record, score } = input;
  if (!record || !score) return { available: false, reason: "This clip has no V2 score to build a correction from." };
  const pc = score.coaching.primaryCorrection;
  if (!pc) return { available: false, reason: "No correction was assigned for this attempt." };
  const misses = judgeValues(record, input.inputs ?? {}).filter((j) => j.criterionId === pc.criterionId && j.status === "not_met" && j.threshold != null && j.metric.value != null);
  if (!misses.length) return { available: false, reason: "The assigned correction has no single measured miss to illustrate." };
  // The furthest miss.
  const worst = misses.reduce((a, b) => (Math.abs(b.metric.value! - b.threshold!) > Math.abs(a.metric.value! - a.threshold!) ? b : a));
  const t = keyTimestamp(worst.metric as MetricValue);
  if (t == null) return { available: false, reason: "The missed value has no frame to show it on." };
  const m = poseAt(source, t);
  if (m.kind !== "exact" || m.frame.framing !== "full") return { available: false, reason: "The frame the miss was read from wasn't observed in full." };
  const { displayWidth: w, displayHeight: h } = source.video;
  const p = framePoints(m.frame, w, h);
  const onset = record.events.find((e) => e.kind === "movement_onset");
  const travel: 1 | -1 = onset?.detail?.direction === "image_left" ? -1 : 1;
  const adj = adjustmentFor(worst.metric.metricId, p, travel);
  if (!adj) return { available: false, reason: `"${worst.label}" has no single-joint change that can be drawn honestly yet.` };
  const target = feasibleTarget(worst.metric.metricId, worst.threshold!);
  const x = solve(adj, p, target);
  if (x == null) return { available: false, reason: "No single change of that joint reaches the target from this pose." };
  const adjusted = adj.apply(p, x);
  const after = adj.measure(adjusted);
  if (after == null || Math.abs(after - target) > 0.5) return { available: false, reason: "The change couldn't be drawn accurately on this pose." };
  const norm: Record<string, Pt> = {};
  for (const [n, v] of Object.entries(adjusted)) norm[n] = { x: v.x / w, y: v.y / h };
  const unit = worst.metric.unit === "deg" ? "°" : ` ${worst.metric.unit}`;
  const from = Math.round(worst.metric.value!);
  const to = Math.round(target);
  return {
    available: true,
    criterionId: pc.criterionId,
    criterionLabel: worst.label,
    cue: pc.cue,
    tMs: t,
    holdMs: CORRECTION_HOLD_MS,
    points: norm,
    change: adj.change,
    fromValue: worst.metric.value!,
    toValue: target,
    unit: worst.metric.unit,
    caption: `Illustration: your pose with one change, ${adj.change.toLowerCase()} ${from}${unit} → ${to}${unit}. Not a recorded movement.`,
  };
}
