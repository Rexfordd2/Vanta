/**
 * Vanta Vision source: the observed pose frames for one clip, on the clip's own
 * media timeline (ms from the start of the video, as the browser presents it).
 *
 * Nothing here fills gaps. A moment with no observed frame close enough has no pose,
 * and the overlay says so instead of drawing a guess.
 */

import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { MotionCaptureSession } from "@/lib/motion-capture/types";

export interface VisionLandmark {
  x: number;
  y: number;
  visibility?: number;
}

export interface VisionFrame {
  tMs: number;
  landmarks: Record<string, VisionLandmark>;
  /** "partial" when part of the body was outside the picture; drawn as low confidence. */
  framing: "full" | "partial";
}

export interface VisionVideo {
  displayWidth: number;
  displayHeight: number;
  durationMs: number;
  /** Measured or nominal source frame rate; null when unknown. */
  sourceFrameRateHz: number | null;
}

export type VisionOrigin =
  /** The full V2 session from this device, straight after analysis. */
  | "live_capture"
  /** The pose samples saved beside a stored video; partial frames removed, maybe thinned. */
  | "saved_pose_samples";

export interface VisionSource {
  origin: VisionOrigin;
  video: VisionVideo;
  /** Ascending by time, unique timestamps. */
  frames: VisionFrame[];
  /** Median gap between consecutive frames, ms; null with fewer than 2 frames. */
  medianIntervalMs: number | null;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function finalize(origin: VisionOrigin, video: VisionVideo, frames: VisionFrame[]): VisionSource {
  const sorted = [...frames].sort((a, b) => a.tMs - b.tMs);
  const unique: VisionFrame[] = [];
  for (const f of sorted) {
    if (!Number.isFinite(f.tMs)) continue;
    if (unique.length && f.tMs <= unique[unique.length - 1].tMs) continue;
    unique.push(f);
  }
  const gaps: number[] = [];
  for (let i = 1; i < unique.length; i++) gaps.push(unique[i].tMs - unique[i - 1].tMs);
  return { origin, video, frames: unique, medianIntervalMs: median(gaps) };
}

export function visionSourceFromSession(session: MotionCaptureSession): VisionSource {
  return finalize(
    "live_capture",
    {
      displayWidth: session.video.displayWidth,
      displayHeight: session.video.displayHeight,
      durationMs: session.video.durationMs,
      sourceFrameRateHz: session.video.sourceFrameRateHz || null,
    },
    session.frames.map((f) => ({
      tMs: f.timestampMs,
      framing: f.framing,
      landmarks: Object.fromEntries(
        Object.entries(f.landmarks).map(([k, p]) => [k, { x: p.x, y: p.y, ...(p.visibility != null ? { visibility: p.visibility } : {}) }])
      ),
    }))
  );
}

/**
 * Saved pose samples (the sidecar beside a stored video). The stored video carries no
 * dimensions or frame rate in that file, so they come from the loaded video element.
 */
export function visionSourceFromPoseSamples(frames: readonly LandmarkFrame[], video: VisionVideo): VisionSource {
  return finalize(
    "saved_pose_samples",
    video,
    frames.map((f) => ({
      tMs: f.timestampMs,
      framing: "full" as const,
      landmarks: Object.fromEntries(
        Object.entries(f.landmarks).map(([k, p]) => [k, { x: p.x, y: p.y, ...(p.visibility != null ? { visibility: p.visibility } : {}) }])
      ),
    }))
  );
}

/** How a looked-up pose relates to the requested moment. */
export type PoseMatch =
  /** An observed frame within one source frame of the moment. */
  | { kind: "exact"; frame: VisionFrame; offsetMs: number }
  /** The nearest observed frame, further than one source frame but inside the hold window. */
  | { kind: "nearest"; frame: VisionFrame; offsetMs: number }
  | { kind: "none"; reason: "no_frames" | "outside_capture" | "gap" };

/** Longest a pose may be held to a moment it wasn't observed at. */
export const MAX_HOLD_MS = 60;

function halfSourceFrameMs(video: VisionVideo): number {
  const fps = video.sourceFrameRateHz && video.sourceFrameRateHz > 0 ? video.sourceFrameRateHz : 30;
  return 500 / fps;
}

/**
 * The observed pose for a media time. Never interpolates. A frame further than half
 * the local gap away (or MAX_HOLD_MS) is not shown, so dropped or missing stretches of
 * the capture read as missing.
 */
export function poseAt(source: VisionSource, tMs: number): PoseMatch {
  const fr = source.frames;
  if (fr.length === 0) return { kind: "none", reason: "no_frames" };
  // Binary search: first frame with t >= tMs.
  let lo = 0;
  let hi = fr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fr[mid].tMs < tMs) lo = mid + 1;
    else hi = mid;
  }
  const after = fr[lo];
  const before = lo > 0 ? fr[lo - 1] : undefined;
  const exactWindow = halfSourceFrameMs(source.video) + 0.5;
  const candidates = [before, after].filter((f): f is VisionFrame => !!f);
  let best = candidates[0];
  for (const c of candidates) if (Math.abs(c.tMs - tMs) < Math.abs(best.tMs - tMs)) best = c;
  const offset = best.tMs - tMs;
  if (Math.abs(offset) <= exactWindow) return { kind: "exact", frame: best, offsetMs: offset };
  if (!before || !after) {
    // Before the first or after the last observed frame.
    const edge = !before ? fr[0] : fr[fr.length - 1];
    const d = Math.abs(edge.tMs - tMs);
    return d <= Math.min(MAX_HOLD_MS, (source.medianIntervalMs ?? 0) / 2)
      ? { kind: "nearest", frame: edge, offsetMs: edge.tMs - tMs }
      : { kind: "none", reason: "outside_capture" };
  }
  const hold = Math.min(MAX_HOLD_MS, (after.tMs - before.tMs) / 2);
  return Math.abs(offset) <= hold ? { kind: "nearest", frame: best, offsetMs: offset } : { kind: "none", reason: "gap" };
}

/** Observed frame times inside [fromMs, toMs], for frame stepping between real samples. */
export function frameTimes(source: VisionSource): number[] {
  return source.frames.map((f) => f.tMs);
}

/** Next (dir 1) or previous (dir -1) observed frame time from tMs; null at the ends. */
export function stepObserved(source: VisionSource, tMs: number, dir: 1 | -1): number | null {
  const fr = source.frames;
  if (dir === 1) {
    for (const f of fr) if (f.tMs > tMs + 0.5) return f.tMs;
    return null;
  }
  for (let i = fr.length - 1; i >= 0; i--) if (fr[i].tMs < tMs - 0.5) return fr[i].tMs;
  return null;
}

/**
 * Checks that a video and its pose samples share a timeline: the samples must sit
 * inside the video's duration. A mismatch means the overlay would be drawn on the
 * wrong moments, so the player turns overlays off and says why.
 */
export function checkTimelineAlignment(source: VisionSource, videoDurationMs: number): { ok: true } | { ok: false; detail: string } {
  if (!Number.isFinite(videoDurationMs) || videoDurationMs <= 0) return { ok: false, detail: "The video's length isn't known yet." };
  const last = source.frames[source.frames.length - 1];
  const slack = halfSourceFrameMs(source.video) * 2 + 1;
  if (last && last.tMs > videoDurationMs + slack) {
    return { ok: false, detail: "The pose samples run past the end of this video, so they don't belong to it." };
  }
  if (source.video.durationMs > 0 && Math.abs(source.video.durationMs - videoDurationMs) > Math.max(250, slack)) {
    return { ok: false, detail: "This video's length doesn't match the analysed clip." };
  }
  return { ok: true };
}
