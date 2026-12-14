/**
 * Vanta Ghost skeleton: a tree of body segments rooted at the hip centre, segment
 * lengths estimated from observed frames, and retargeting of a reference pose onto
 * an athlete's proportions.
 *
 * Everything here works in display pixels of one video. Lengths read from a single
 * uncalibrated camera are projected lengths, so they give proportions, not exact
 * body measurements.
 */

import type { VisionFrame, VisionSource } from "@/lib/vision/source";
import { poseAt } from "@/lib/vision/source";

export interface Pt {
  x: number;
  y: number;
}

/** Virtual joints computed from two landmarks. */
export const HIP_CENTRE = "hip_centre";
export const SHOULDER_CENTRE = "shoulder_centre";

/** Parent → child, in an order where every parent comes before its children. */
export const GHOST_SEGMENTS: ReadonlyArray<readonly [string, string]> = [
  [HIP_CENTRE, "left_hip"],
  [HIP_CENTRE, "right_hip"],
  ["left_hip", "left_knee"],
  ["right_hip", "right_knee"],
  ["left_knee", "left_ankle"],
  ["right_knee", "right_ankle"],
  ["left_ankle", "left_heel"],
  ["right_ankle", "right_heel"],
  ["left_ankle", "left_foot_index"],
  ["right_ankle", "right_foot_index"],
  [HIP_CENTRE, SHOULDER_CENTRE],
  [SHOULDER_CENTRE, "left_shoulder"],
  [SHOULDER_CENTRE, "right_shoulder"],
  ["left_shoulder", "left_elbow"],
  ["right_shoulder", "right_elbow"],
  ["left_elbow", "left_wrist"],
  ["right_elbow", "right_wrist"],
  [SHOULDER_CENTRE, "nose"],
];

export function segmentKey(parent: string, child: string): string {
  return `${parent}>${child}`;
}

/** The same segment on the other side of the body, or null for midline segments. */
export function mirrorSegmentKey(key: string): string | null {
  if (!/left_|right_/.test(key)) return null;
  const swapped = key.replace(/left_|right_/g, (m) => (m === "left_" ? "right_" : "left_"));
  return swapped === key ? null : swapped;
}

/** Lines drawn for a ghost: the tree plus the shoulder and hip girdles. */
export const GHOST_DRAW_LINES: ReadonlyArray<readonly [string, string]> = [
  ["left_shoulder", "right_shoulder"],
  ["left_hip", "right_hip"],
  ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"],
  ["left_shoulder", "left_elbow"],
  ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"],
  ["right_elbow", "right_wrist"],
  ["left_hip", "left_knee"],
  ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"],
  ["right_knee", "right_ankle"],
  ["left_ankle", "left_heel"],
  ["left_heel", "left_foot_index"],
  ["left_ankle", "left_foot_index"],
  ["right_ankle", "right_heel"],
  ["right_heel", "right_foot_index"],
  ["right_ankle", "right_foot_index"],
];

export const GHOST_MIN_VISIBILITY = 0.5;

/** Visible landmarks of a frame in display pixels, plus the hip and shoulder centres. */
export function framePoints(frame: VisionFrame, width: number, height: number, minVisibility = GHOST_MIN_VISIBILITY): Record<string, Pt> {
  const out: Record<string, Pt> = {};
  for (const [name, lm] of Object.entries(frame.landmarks)) {
    if ((lm.visibility ?? 1) < minVisibility) continue;
    if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) continue;
    out[name] = { x: lm.x * width, y: lm.y * height };
  }
  const mid = (a: string, b: string) => (out[a] && out[b] ? { x: (out[a].x + out[b].x) / 2, y: (out[a].y + out[b].y) / 2 } : undefined);
  const hc = mid("left_hip", "right_hip");
  const sc = mid("left_shoulder", "right_shoulder");
  if (hc) out[HIP_CENTRE] = hc;
  if (sc) out[SHOULDER_CENTRE] = sc;
  return out;
}

const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

export interface SegmentLength {
  /** Estimated in-plane length, display pixels. */
  lengthPx: number;
  /** Frames the estimate came from. */
  samples: number;
  /** (p90 − p50) / p90: how much the projected length varied; high means out-of-plane motion. */
  spread: number;
}

export type SegmentLengths = Record<string, SegmentLength>;

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/**
 * Segment lengths from every fully framed sample. A segment turned away from the
 * camera looks shorter, never longer, so the 90th percentile of projected lengths is
 * used as the in-plane estimate. Paired limbs are averaged when both sides were seen
 * and agree within 15%, which keeps a half-hidden far limb from shrinking the ghost.
 */
export function estimateSegmentLengths(source: VisionSource, minSamples = 5): SegmentLengths {
  const { displayWidth: w, displayHeight: h } = source.video;
  const lists = new Map<string, number[]>();
  for (const f of source.frames) {
    if (f.framing !== "full") continue;
    const p = framePoints(f, w, h);
    for (const [a, b] of GHOST_SEGMENTS) {
      if (!p[a] || !p[b]) continue;
      const k = segmentKey(a, b);
      const d = dist(p[a], p[b]);
      if (d <= 0) continue;
      if (!lists.has(k)) lists.set(k, []);
      lists.get(k)!.push(d);
    }
  }
  const raw: SegmentLengths = {};
  for (const [k, xs] of lists) {
    if (xs.length < minSamples) continue;
    const s = [...xs].sort((x, y) => x - y);
    const p90 = quantile(s, 0.9);
    raw[k] = { lengthPx: p90, samples: s.length, spread: p90 > 0 ? (p90 - quantile(s, 0.5)) / p90 : 0 };
  }
  const out: SegmentLengths = { ...raw };
  for (const k of Object.keys(raw)) {
    const m = mirrorSegmentKey(k);
    if (!m || !raw[m]) continue;
    const a = raw[k].lengthPx;
    const b = raw[m].lengthPx;
    if (Math.abs(a - b) / Math.max(a, b) <= 0.15) out[k] = { ...raw[k], lengthPx: (a + b) / 2 };
  }
  return out;
}

/** Sum of the leg and trunk chain, used as a body scale when a segment is missing. */
export function bodyScale(lengths: SegmentLengths): number | null {
  const pick = (a: string, b: string) => lengths[segmentKey(a, b)]?.lengthPx ?? lengths[segmentKey(a.replace("left_", "right_"), b.replace("left_", "right_"))]?.lengthPx;
  const thigh = pick("left_hip", "left_knee");
  const shin = pick("left_knee", "left_ankle");
  const trunk = lengths[segmentKey(HIP_CENTRE, SHOULDER_CENTRE)]?.lengthPx;
  if (thigh == null || shin == null || trunk == null) return null;
  return thigh + shin + trunk;
}

/** Which way a side-on athlete faces: 1 = toward +x, −1 = toward −x, null when unclear. */
export function facingDirection(source: VisionSource): 1 | -1 | null {
  const { displayWidth: w, displayHeight: h } = source.video;
  let votes = 0;
  let n = 0;
  for (const f of source.frames) {
    if (f.framing !== "full") continue;
    const p = framePoints(f, w, h);
    for (const side of ["left", "right"]) {
      const toe = p[`${side}_foot_index`];
      const heel = p[`${side}_heel`];
      if (toe && heel && Math.abs(toe.x - heel.x) > 2) {
        votes += Math.sign(toe.x - heel.x);
        n++;
      }
    }
    if (p.nose && p[SHOULDER_CENTRE] && Math.abs(p.nose.x - p[SHOULDER_CENTRE].x) > 2) {
      votes += Math.sign(p.nose.x - p[SHOULDER_CENTRE].x);
      n++;
    }
  }
  if (n < 3 || Math.abs(votes) / n < 0.5) return null;
  return votes > 0 ? 1 : -1;
}

export interface RetargetOptions {
  /** Reference segment lengths (reference video pixels). */
  referenceLengths: SegmentLengths;
  /** Athlete segment lengths (athlete video pixels). */
  athleteLengths: SegmentLengths;
  /** Where the ghost's hip centre goes, athlete video pixels. */
  root: Pt;
  /** Flip left–right so a reference filmed facing the other way faces the athlete's way. */
  mirror: boolean;
}

export interface RetargetedPose {
  /** Ghost joints in athlete video pixels. */
  points: Record<string, Pt>;
  /** Segments drawn with a length scaled from the body, not measured on the athlete. */
  estimatedSegments: string[];
}

/**
 * Puts a reference pose on the athlete's body: every segment keeps the reference's
 * direction (so its joint angles are unchanged) and takes the athlete's length (so
 * the limb proportions are the athlete's). Joints the reference didn't see are left
 * out together with everything below them, never guessed.
 */
export function retargetPose(referencePoints: Record<string, Pt>, opts: RetargetOptions): RetargetedPose | null {
  const refRoot = referencePoints[HIP_CENTRE];
  if (!refRoot) return null;
  const refScale = bodyScale(opts.referenceLengths);
  const athScale = bodyScale(opts.athleteLengths);
  const ratio = refScale && athScale ? athScale / refScale : null;
  const sx = opts.mirror ? -1 : 1;
  const name = (n: string) => (opts.mirror ? n.replace(/left_|right_/, (m) => (m === "left_" ? "right_" : "left_")) : n);

  const points: Record<string, Pt> = { [HIP_CENTRE]: { ...opts.root } };
  const estimated: string[] = [];
  for (const [parent, child] of GHOST_SEGMENTS) {
    const rp = referencePoints[parent];
    const rc = referencePoints[child];
    const outParent = points[name(parent)];
    if (!rp || !rc || !outParent) continue;
    const dx = (rc.x - rp.x) * sx;
    const dy = rc.y - rp.y;
    const refLen = Math.hypot(dx, dy);
    if (refLen < 1e-6) {
      // The reference shows these joints on top of each other (e.g. hips side-on): keep them so.
      points[name(child)] = { ...outParent };
      continue;
    }
    // The athlete's own segment carries the athlete's name for it after mirroring.
    const k = segmentKey(name(parent), name(child));
    let len = opts.athleteLengths[k]?.lengthPx;
    if (len == null) {
      if (ratio == null) continue;
      len = refLen * ratio;
      estimated.push(k);
    }
    points[name(child)] = { x: outParent.x + (dx / refLen) * len, y: outParent.y + (dy / refLen) * len };
  }
  return { points, estimatedSegments: estimated };
}

/** The athlete's own hip centre at a media time, from an observed frame only. */
export function observedRoot(source: VisionSource, tMs: number): Pt | null {
  const m = poseAt(source, tMs);
  if (m.kind === "none") return null;
  return framePoints(m.frame, source.video.displayWidth, source.video.displayHeight)[HIP_CENTRE] ?? null;
}
