/**
 * Per-frame readings drawn on the video: joint angles and movement paths.
 *
 * Angles use the same display-pixel formulas as the measurement engine, so a 45° lean
 * reads 45° on portrait and landscape video alike. A reading exists only on an observed
 * frame where every landmark it needs was visible.
 */

import type { MotionFrame } from "@/lib/motion-capture/types";
import { betterSide, point } from "@/lib/measurement/body";
import type { FrameSize } from "@/lib/measurement/geometry";
import { BODY_LINE, ELBOW, HIP, KNEE, jointAngle, shinAngle, trunkInclination } from "@/lib/measurement/posture";
import type { MeasurementFamily, MeasurementProfile } from "@/lib/measurement/profile-types";
import type { VisionFrame, VisionSource } from "./source";

export type AngleId = "knee" | "hip" | "elbow" | "body_line" | "trunk" | "shin";

export const ANGLE_LABELS: Record<AngleId, string> = {
  knee: "Knee",
  hip: "Hip",
  elbow: "Elbow",
  body_line: "Body line",
  trunk: "Trunk lean",
  shin: "Shin angle",
};

const JOINTS: Partial<Record<AngleId, readonly [string, string, string]>> = {
  knee: KNEE,
  hip: HIP,
  elbow: ELBOW,
  body_line: BODY_LINE,
};

export interface AngleReading {
  id: AngleId;
  label: string;
  deg: number;
  /** Landmark the label is anchored to (normalized). */
  anchor: { x: number; y: number };
  /** The three points of an interior angle, for drawing the arc. */
  arm?: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
}

/** The engine's posture helpers read only `landmarks`; this view satisfies them. */
function asMotionFrame(f: VisionFrame): MotionFrame {
  return { landmarks: f.landmarks } as unknown as MotionFrame;
}

/** Angles worth showing for a measurement profile; empty for clock-only games. */
export function anglesForProfile(profile: Pick<MeasurementProfile, "family" | "cyclic"> | null): AngleId[] {
  if (!profile) return ["knee", "hip", "trunk"];
  const fam: MeasurementFamily = profile.family;
  if (fam === "device_clock") return [];
  if (fam === "cyclic") {
    const j = profile.cyclic?.joint?.join(",");
    if (j === ELBOW.join(",")) return ["elbow", "body_line"];
    return ["knee", "hip", "trunk"];
  }
  if (fam === "acceleration" || fam === "sprint") return ["trunk", "shin"];
  if (fam === "jump" || fam === "landing") return ["knee", "hip", "trunk"];
  return ["knee", "trunk"];
}

export function readAngles(frame: VisionFrame, size: FrameSize, ids: readonly AngleId[]): AngleReading[] {
  const mf = asMotionFrame(frame);
  const out: AngleReading[] = [];
  const norm = (p: { x: number; y: number }) => ({ x: p.x / size.width, y: p.y / size.height });
  for (const id of ids) {
    const joint = JOINTS[id];
    if (joint) {
      const side = betterSide(mf, joint);
      const a = point(mf, `${side}_${joint[0]}`, size);
      const b = point(mf, `${side}_${joint[1]}`, size);
      const c = point(mf, `${side}_${joint[2]}`, size);
      const deg = jointAngle(mf, size, joint, side);
      if (deg == null || !a || !b || !c) continue;
      out.push({ id, label: ANGLE_LABELS[id], deg, anchor: norm(b), arm: [norm(a), norm(b), norm(c)] });
      continue;
    }
    if (id === "trunk") {
      const deg = trunkInclination(mf, size);
      const side = betterSide(mf, ["hip", "shoulder"]);
      const hip = point(mf, `${side}_hip`, size);
      if (deg == null || !hip) continue;
      out.push({ id, label: ANGLE_LABELS[id], deg: Math.abs(deg), anchor: norm(hip) });
      continue;
    }
    if (id === "shin") {
      const deg = shinAngle(mf, size);
      const side = betterSide(mf, ["knee", "ankle"]);
      const knee = point(mf, `${side}_knee`, size);
      if (deg == null || !knee) continue;
      out.push({ id, label: ANGLE_LABELS[id], deg: Math.abs(deg), anchor: norm(knee) });
    }
  }
  return out;
}

export type PathPointId = "hip_centre" | "left_wrist" | "right_wrist" | "nose";

export const PATH_LABELS: Record<PathPointId, string> = {
  hip_centre: "Hip path",
  left_wrist: "Left wrist path",
  right_wrist: "Right wrist path",
  nose: "Head path",
};

function pathPoint(f: VisionFrame, id: PathPointId, minVis = 0.5): { x: number; y: number } | null {
  const vis = (n: string) => {
    const p = f.landmarks[n];
    return p && (p.visibility ?? 0) >= minVis ? p : null;
  };
  if (id === "hip_centre") {
    const l = vis("left_hip");
    const r = vis("right_hip");
    if (l && r) return { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
    return l ?? r;
  }
  const p = vis(id);
  return p ? { x: p.x, y: p.y } : null;
}

/**
 * Trail of one body point over the observed frames in [tMs - windowMs, tMs]. The trail
 * is split wherever samples are further apart than `maxGapMs`, so a missing stretch is
 * drawn as a break, never bridged.
 */
export function movementPath(source: VisionSource, id: PathPointId, tMs: number, windowMs: number, maxGapMs = 150): Array<Array<{ x: number; y: number; tMs: number }>> {
  const segs: Array<Array<{ x: number; y: number; tMs: number }>> = [];
  let cur: Array<{ x: number; y: number; tMs: number }> = [];
  let lastT = -Infinity;
  for (const f of source.frames) {
    if (f.tMs < tMs - windowMs) continue;
    if (f.tMs > tMs + 0.5) break;
    const p = f.framing === "full" ? pathPoint(f, id) : null;
    if (!p || f.tMs - lastT > maxGapMs) {
      if (cur.length > 1) segs.push(cur);
      cur = [];
    }
    if (p) {
      cur.push({ ...p, tMs: f.tMs });
      lastT = f.tMs;
    }
  }
  if (cur.length > 1) segs.push(cur);
  return segs;
}

/** Joint-angle series over the whole clip for the synchronized chart: observed frames only. */
export function angleSeries(source: VisionSource, id: AngleId): Array<{ tMs: number; deg: number }> {
  const size = { width: source.video.displayWidth, height: source.video.displayHeight };
  const out: Array<{ tMs: number; deg: number }> = [];
  for (const f of source.frames) {
    if (f.framing !== "full") continue;
    const r = readAngles(f, size, [id])[0];
    if (r) out.push({ tMs: f.tMs, deg: r.deg });
  }
  return out;
}
