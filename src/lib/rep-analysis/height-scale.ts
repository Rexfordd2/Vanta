/**
 * Pixel to centimetre scale from the athlete's entered height.
 *
 * MediaPipe gives no point on top of the head, so the measured span is nose to
 * heel (ankle when a heel is not seen). That span is shorter than full height,
 * so centimetre values from this scale read somewhat high. The view labels
 * them as estimates and shows both inputs, so an athlete can check them.
 *
 * The span is taken from the tallest frames in the clip (the top fifth of all
 * measured spans), where the athlete is most likely standing tall. This is a
 * sampling choice, not a body measurement rule.
 */

import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { median, seenPoint, type VideoSize } from "@/lib/rep-analysis/rep-geometry";

/** Fewer measured frames than this and no scale is offered. */
export const MIN_SCALE_FRAMES = 5;
/** Share of the tallest spans used for the standing estimate. */
export const STANDING_SHARE = 0.2;

export interface HeightScale {
  heightCm: number;
  /** Nose to heel (or ankle) in video pixels while standing tall. */
  spanPx: number;
  spanPoints: "nose_to_heel" | "nose_to_ankle";
  cmPerPx: number;
  framesUsed: number;
}

export type HeightScaleResult =
  | { ok: true; scale: HeightScale }
  | { ok: false; reason: "no_height" | "no_video_size" | "too_few_frames" };

function lowestFoot(frame: LandmarkFrame, names: readonly string[]): number | null {
  let lowest: number | null = null;
  for (const name of names) {
    const point = seenPoint(frame, name);
    if (point && (lowest == null || point.y > lowest)) lowest = point.y;
  }
  return lowest;
}

export interface StandingSpan {
  spanPx: number;
  spanPoints: "nose_to_heel" | "nose_to_ankle";
  framesUsed: number;
}

/** The standing nose-to-heel span in pixels, with or without a height. */
export function measureStandingSpan(
  frames: readonly LandmarkFrame[],
  size: VideoSize | null
): { ok: true; span: StandingSpan } | { ok: false; reason: "no_video_size" | "too_few_frames" } {
  if (!size || size.width <= 0 || size.height <= 0) return { ok: false, reason: "no_video_size" };
  const heelSpans: number[] = [];
  const ankleSpans: number[] = [];
  for (const frame of frames) {
    const nose = seenPoint(frame, "nose");
    if (!nose) continue;
    const heel = lowestFoot(frame, ["left_heel", "right_heel"]);
    const ankle = lowestFoot(frame, ["left_ankle", "right_ankle"]);
    if (heel != null && heel > nose.y) heelSpans.push((heel - nose.y) * size.height);
    if (ankle != null && ankle > nose.y) ankleSpans.push((ankle - nose.y) * size.height);
  }
  const useHeel = heelSpans.length >= MIN_SCALE_FRAMES;
  const spans = useHeel ? heelSpans : ankleSpans;
  if (spans.length < MIN_SCALE_FRAMES) return { ok: false, reason: "too_few_frames" };
  const tallest = [...spans].sort((a, b) => b - a).slice(0, Math.max(1, Math.ceil(spans.length * STANDING_SHARE)));
  return {
    ok: true,
    span: { spanPx: median(tallest)!, spanPoints: useHeel ? "nose_to_heel" : "nose_to_ankle", framesUsed: tallest.length },
  };
}

export function measureHeightScale(
  frames: readonly LandmarkFrame[],
  heightCm: number | null,
  size: VideoSize | null
): HeightScaleResult {
  if (heightCm == null || !Number.isFinite(heightCm) || heightCm <= 0) return { ok: false, reason: "no_height" };
  const standing = measureStandingSpan(frames, size);
  if (!standing.ok) return standing;
  const { spanPx, spanPoints, framesUsed } = standing.span;
  return { ok: true, scale: { heightCm, spanPx, spanPoints, cmPerPx: heightCm / spanPx, framesUsed } };
}
