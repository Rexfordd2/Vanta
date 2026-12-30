/**
 * Skeleton lines for the Rep Analysis video overlay.
 *
 * The pose frames are sampled at about 12 per second, so the overlay would
 * step between them. Between two neighbouring frames that are close enough
 * together, each point is placed in a straight line from one to the other.
 * That is drawing only: no value shown in the panel or used for a score is
 * interpolated.
 */

import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import { seenPoint } from "@/lib/rep-analysis/rep-geometry";

/** Body segments drawn on the video, MediaPipe Pose names. */
export const SKELETON_SEGMENTS: readonly (readonly [string, string])[] = [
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
  ["right_ankle", "right_heel"],
  ["right_heel", "right_foot_index"],
];

/** Neighbouring frames further apart than this are not blended; the nearest is drawn instead. */
export const MAX_BLEND_GAP_MS = 250;

export interface OverlayPoint {
  x: number;
  y: number;
}

export interface OverlayLine {
  id: string;
  from: OverlayPoint;
  to: OverlayPoint;
  /** Left side, right side, or across the body. */
  side: "left" | "right" | "centre";
}

function bracket(frames: readonly LandmarkFrame[], ms: number): [LandmarkFrame, LandmarkFrame] | null {
  if (frames.length === 0) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.timestampMs < ms) lo = mid + 1;
    else hi = mid;
  }
  const after = frames[lo]!;
  const before = lo > 0 && after.timestampMs > ms ? frames[lo - 1]! : after;
  return [before, after];
}

/**
 * The pose at a time, for drawing. Points seen in both neighbours are blended
 * by time; a point seen in only one is taken from the nearer frame if that is
 * the one that has it. Frames must be sorted by time.
 */
export function poseAt(frames: readonly LandmarkFrame[], ms: number): LandmarkFrame | null {
  const pair = bracket(frames, ms);
  if (!pair) return null;
  const [a, b] = pair;
  const span = b.timestampMs - a.timestampMs;
  const nearer = Math.abs(a.timestampMs - ms) <= Math.abs(b.timestampMs - ms) ? a : b;
  if (a === b || span <= 0 || span > MAX_BLEND_GAP_MS) return nearer;
  const t = Math.max(0, Math.min(1, (ms - a.timestampMs) / span));
  const landmarks: Record<string, LandmarkPoint> = {};
  const names = new Set([...Object.keys(a.landmarks), ...Object.keys(b.landmarks)]);
  for (const name of names) {
    const pa = seenPoint(a, name);
    const pb = seenPoint(b, name);
    if (pa && pb) {
      landmarks[name] = {
        x: pa.x + (pb.x - pa.x) * t,
        y: pa.y + (pb.y - pa.y) * t,
        visibility: Math.min(pa.visibility ?? 1, pb.visibility ?? 1),
      };
    } else {
      const only = nearer === a ? pa : pb;
      if (only) landmarks[name] = only;
    }
  }
  return { frameIndex: nearer.frameIndex, timestampMs: ms, landmarks };
}

function sideOf(a: string, b: string): OverlayLine["side"] {
  if (a.startsWith("left_") && b.startsWith("left_")) return "left";
  if (a.startsWith("right_") && b.startsWith("right_")) return "right";
  return "centre";
}

/** Segments whose two ends are both seen, as shares of the frame (0 to 1). */
export function skeletonLines(frame: LandmarkFrame | null): OverlayLine[] {
  if (!frame) return [];
  const lines: OverlayLine[] = [];
  for (const [a, b] of SKELETON_SEGMENTS) {
    const pa = seenPoint(frame, a);
    const pb = seenPoint(frame, b);
    if (!pa || !pb) continue;
    lines.push({ id: `${a}-${b}`, from: { x: pa.x, y: pa.y }, to: { x: pb.x, y: pb.y }, side: sideOf(a, b) });
  }
  return lines;
}

/** Points at the end of the drawn segments, for small joint dots. */
export function skeletonDots(lines: readonly OverlayLine[]): OverlayPoint[] {
  const seen = new Map<string, OverlayPoint>();
  for (const line of lines) {
    for (const p of [line.from, line.to]) seen.set(`${p.x.toFixed(4)},${p.y.toFixed(4)}`, p);
  }
  return [...seen.values()];
}
