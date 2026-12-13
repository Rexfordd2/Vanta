/**
 * Turning pixels into metres, only when the clip supports it.
 *
 * - A reference object or distance markers in the plane of movement: calibrated.
 * - Athlete height: approximate (±20%), and only in a side view, because stature alone
 *   can't fix scale across perspective and depth.
 * - Nothing, or a method this build doesn't support: uncalibrated; distances and speeds
 *   are reported in body lengths instead.
 */

import type { CalibrationResult } from "./types";
import type { CameraView } from "@/lib/motion-capture/types";
import { distance, toPixels, type FrameSize, type Pt } from "./geometry";

export type CalibrationInput =
  | { method: "none" }
  | {
      method: "reference_object";
      lengthMetres: number;
      /** Ends of the object in normalized image coordinates. */
      a: Pt;
      b: Pt;
      /** The athlete or coach confirms the object lies in the plane the athlete moves in. */
      inMovementPlane: boolean;
    }
  | {
      method: "distance_markers";
      /** Marker positions (normalized) with their distance along the line, in metres. */
      markers: Array<{ x: number; y: number; metres: number }>;
      inMovementPlane: boolean;
    }
  | { method: "athlete_height"; statureMetres: number }
  | { method: "camera_calibration" };

/** A reference shorter than this on screen gives too coarse a scale. */
export const MIN_REFERENCE_PX = 40;
/** Shoulder→ankle segment length as a share of stature (approximation for athlete-height scaling). */
export const SHOULDER_TO_ANKLE_SHARE_OF_STATURE = 0.78;
export const ATHLETE_HEIGHT_RELATIVE_UNCERTAINTY = 0.2;
/** Markers that disagree with a single straight-line scale by more than this are rejected. */
export const MAX_MARKER_RESIDUAL_SHARE = 0.05;

const uncal = (notes: string[] = []): CalibrationResult => ({
  method: "none",
  status: "uncalibrated",
  metresPerPixel: null,
  relativeUncertainty: null,
  notes,
});

export function resolveCalibration(
  input: CalibrationInput | undefined,
  ctx: { size: FrameSize; view: CameraView; bodyLengthPx: number | null }
): CalibrationResult {
  if (!input || input.method === "none") {
    return uncal(["No calibration given: distances and speeds are in body lengths."]);
  }
  const failed = (notes: string[]): CalibrationResult => ({
    method: input.method,
    status: "failed",
    metresPerPixel: null,
    relativeUncertainty: null,
    notes,
  });

  switch (input.method) {
    case "reference_object": {
      if (!(input.lengthMetres > 0)) return failed(["Reference length must be positive."]);
      if (!input.inMovementPlane) return failed(["Reference object is not in the plane of movement."]);
      const px = distance(toPixels(input.a, ctx.size), toPixels(input.b, ctx.size));
      if (px < MIN_REFERENCE_PX) return failed([`Reference spans ${px.toFixed(0)} px; at least ${MIN_REFERENCE_PX} px is needed.`]);
      return {
        method: input.method,
        status: "calibrated",
        metresPerPixel: input.lengthMetres / px,
        relativeUncertainty: 2 / px,
        notes: ["Scale from a reference object in the plane of movement."],
      };
    }
    case "distance_markers": {
      if (!input.inMovementPlane) return failed(["Markers are not in the plane of movement."]);
      const m = [...input.markers].sort((a, b) => a.metres - b.metres);
      if (m.length < 2) return failed(["At least two markers are needed."]);
      const first = toPixels(m[0]!, ctx.size);
      const pts = m.map((k) => ({ px: distance(first, toPixels(k, ctx.size)), metres: k.metres - m[0]!.metres }));
      const span = pts[pts.length - 1]!;
      if (span.px < MIN_REFERENCE_PX || span.metres <= 0) return failed(["Markers are too close together on screen."]);
      const scale = span.metres / span.px;
      const worst = Math.max(...pts.map((p) => Math.abs(p.px * scale - p.metres)));
      if (worst > MAX_MARKER_RESIDUAL_SHARE * span.metres) {
        return failed(["Markers don't fit one straight-line scale; check their distances or the camera angle."]);
      }
      return {
        method: input.method,
        status: "calibrated",
        metresPerPixel: scale,
        relativeUncertainty: Math.max(2 / span.px, worst / span.metres),
        notes: [`Scale from ${m.length} distance markers.`],
      };
    }
    case "athlete_height": {
      if (!(input.statureMetres > 0.8 && input.statureMetres < 2.6)) return failed(["Stature must be between 0.8 and 2.6 m."]);
      if (ctx.view !== "sagittal") return failed(["Athlete-height scaling is only used in a side view."]);
      if (!ctx.bodyLengthPx) return failed(["Body length could not be measured in this clip."]);
      return {
        method: input.method,
        status: "approximate",
        metresPerPixel: (input.statureMetres * SHOULDER_TO_ANKLE_SHARE_OF_STATURE) / ctx.bodyLengthPx,
        relativeUncertainty: ATHLETE_HEIGHT_RELATIVE_UNCERTAINTY,
        notes: ["Approximate scale from stature; perspective and depth are not corrected."],
      };
    }
    case "camera_calibration":
      return failed(["Camera calibration is not supported in this build."]);
  }
}
