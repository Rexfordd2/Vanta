/**
 * Live joint values for the frame under the video's playhead. 2D only: what
 * the camera sees. A joint whose points are not seen shows no value.
 */

import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { RepAnalysisExercise, RepJointDefinition } from "@/lib/rep-analysis/rep-analysis-exercises";
import { angleAt, leanFromUpright, seenPoint, toPx, type PxPoint, type VideoSize } from "@/lib/rep-analysis/rep-geometry";
import type { TravelUnit } from "@/lib/rep-analysis/rep-analysis";

export interface JointReading {
  number: number;
  id: string;
  label: string;
  /** Display value with its unit, or null when not measured on this frame. */
  value: string | null;
  /** Marker position as a share of the video frame (0 to 1), or null. */
  anchor: { x: number; y: number } | null;
}

function pointsPx(frame: LandmarkFrame, names: readonly string[], size: VideoSize): { px: PxPoint[]; vis: number } | null {
  const px: PxPoint[] = [];
  let vis = 0;
  for (const name of names) {
    const point = seenPoint(frame, name);
    if (!point) return null;
    px.push(toPx(point, size));
    vis += point.visibility ?? 1;
  }
  return { px, vis };
}

function bestSide(frame: LandmarkFrame, joint: RepJointDefinition, size: VideoSize) {
  const a = pointsPx(frame, joint.points, size);
  const b = joint.mirror ? pointsPx(frame, joint.mirror, size) : null;
  if (a && b) return b.vis > a.vis ? { ...b, mirrored: true } : { ...a, mirrored: false };
  if (a) return { ...a, mirrored: false };
  return b ? { ...b, mirrored: true } : null;
}

/** The anchor on the side that was measured, so the marker sits on the joint being read. */
export function mirroredAnchor(anchor: string): string {
  if (anchor.startsWith("left_")) return `right_${anchor.slice(5)}`;
  if (anchor.startsWith("right_")) return `left_${anchor.slice(6)}`;
  return anchor;
}

export function formatTravel(value: number, unit: TravelUnit): string {
  const sign = value > 0 ? "+" : "";
  return unit === "cm" ? `${sign}${value.toFixed(1)} cm` : `${sign}${value.toFixed(1)}%`;
}

export function readJoints(
  exercise: RepAnalysisExercise,
  frame: LandmarkFrame | null,
  size: VideoSize | null,
  travelValue: number | null,
  unit: TravelUnit
): JointReading[] {
  return exercise.joints.map((joint, i) => {
    const anchorPoint = frame ? seenPoint(frame, joint.anchor) : null;
    const reading: JointReading = {
      number: i + 1,
      id: joint.id,
      label: joint.label,
      value: null,
      anchor: anchorPoint ? { x: anchorPoint.x, y: anchorPoint.y } : null,
    };
    if (!frame || !size) return reading;
    if (joint.kind === "travel") {
      reading.value = travelValue == null ? null : formatTravel(travelValue, unit);
      return reading;
    }
    const side = bestSide(frame, joint, size);
    if (!side) return reading;
    if (side.mirrored) {
      const moved = seenPoint(frame, mirroredAnchor(joint.anchor));
      if (moved) reading.anchor = { x: moved.x, y: moved.y };
    }
    const degrees =
      joint.kind === "angle" ? angleAt(side.px[0]!, side.px[1]!, side.px[2]!) : leanFromUpright(side.px[0]!, side.px[1]!);
    reading.value = degrees == null ? null : `${Math.round(degrees)}°`;
    return reading;
  });
}
