/**
 * Builds what to draw at one media time. Pure: the player and the exporter both call
 * it, so a downloaded video shows exactly what the player showed at each moment.
 */

import { JOINT_MAP_CONNECTIONS } from "@/lib/capture/capture-joint-map";
import type { MeasurementRecord } from "@/lib/measurement/types";
import type { ScoreInputs, V2ScoreResult } from "@/lib/scoring-v2/types";
import { annotationsAt, type CoachAnnotation } from "./annotations";
import { buildHud, hudShowsPose, type HudInput, type HudModel, type HudMode } from "./hud";
import { readAngles, movementPath, type AngleId, type PathPointId } from "./readings";
import { deviations as buildDeviations, deviationsAt, repStateAt, timelineMarkers, velocityReadings, elapsedFromOnset, eventsAt, eventText, type Deviation, type TimelineMarker } from "./record-layers";
import { poseAt, type PoseMatch, type VisionSource } from "./source";
import { GHOST_COLOR, VISION_ACCENT, VISION_NEUTRAL, VISION_STATUS, type VisionStatus } from "./status";
import { GHOST_DRAW_LINES } from "@/lib/ghost/skeleton";
import type { GhostTrack } from "@/lib/ghost/track";
import type { GhostDeviation } from "@/lib/ghost/compare";

export type LayerId =
  | "landmarks"
  | "skeleton"
  | "angles"
  | "equipment"
  | "paths"
  | "phases"
  | "reps"
  | "timing"
  | "velocity"
  | "deviations"
  | "annotations"
  | "confidence"
  | "ghost";

export interface LayerInfo {
  id: LayerId;
  label: string;
  /** Set when the layer can't be shown for this clip, with the reason. */
  unavailable?: string;
}

export const LAYER_LABELS: Record<LayerId, string> = {
  landmarks: "Landmarks",
  skeleton: "Skeleton",
  angles: "Joint angles",
  equipment: "Equipment path",
  paths: "Movement paths",
  phases: "Phases",
  reps: "Rep counter",
  timing: "Timing",
  velocity: "Velocity",
  deviations: "Deviations",
  annotations: "Coach notes",
  confidence: "Confidence",
  ghost: "Ghost",
};

export const DEFAULT_LAYERS: Record<LayerId, boolean> = {
  landmarks: true,
  skeleton: true,
  angles: true,
  equipment: false,
  paths: false,
  phases: true,
  reps: true,
  timing: true,
  velocity: true,
  deviations: true,
  annotations: true,
  confidence: true,
  ghost: true,
};

export interface SceneInput {
  source: VisionSource | null;
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
  scoreInputs?: ScoreInputs;
  mode: HudMode;
  hudExtras?: Omit<HudInput, "mode" | "tMs" | "record" | "score" | "deviations">;
  layers: Record<LayerId, boolean>;
  angleIds: readonly AngleId[];
  pathIds?: readonly PathPointId[];
  annotations?: readonly CoachAnnotation[];
  /** Precomputed with `prepareScene` so markers aren't rebuilt every frame. */
  prepared?: PreparedScene;
  ghost?: SceneGhostInput | null;
}

export interface SceneGhostInput {
  track: GhostTrack;
  /** 0–1. */
  opacity: number;
  /** Shown on the video near the moment each was found. */
  deviations?: readonly GhostDeviation[];
  /** One line naming the reference, shown in the HUD and drawn into exports. */
  provenance?: string;
}

export interface PreparedScene {
  deviations: Deviation[];
  markers: TimelineMarker[];
}

export function prepareScene(input: Pick<SceneInput, "record" | "score" | "scoreInputs">): PreparedScene {
  const devs = buildDeviations(input.record, input.score, input.scoreInputs);
  return { deviations: devs, markers: timelineMarkers(input.record, devs) };
}

export function layerAvailability(input: Pick<SceneInput, "source" | "record" | "mode"> & { ghost?: SceneGhostInput | null }): LayerInfo[] {
  const noPose = !hudShowsPose(input.mode) ? "React is timed on the phone's clock; no camera skeleton." : !input.source || input.source.frames.length === 0 ? "No pose samples for this clip." : undefined;
  const noRecord = input.record ? undefined : "No measurement record for this clip.";
  const vel = velocityReadings(input.record);
  return (Object.keys(LAYER_LABELS) as LayerId[]).map((id) => {
    let unavailable: string | undefined;
    if (id === "landmarks" || id === "skeleton" || id === "angles" || id === "paths" || id === "confidence") unavailable = noPose;
    if (id === "equipment") unavailable = "No validated bar or implement tracker yet, so equipment paths aren't drawn.";
    if (id === "phases" || id === "reps" || id === "timing" || id === "deviations") unavailable = noRecord;
    if (id === "velocity") unavailable = noRecord ?? (vel.length ? undefined : "No calibrated speed for this clip.");
    if (id === "ghost") unavailable = !hudShowsPose(input.mode) ? "React compares round timings instead of a skeleton." : input.ghost ? undefined : "Pick a reference to show the ghost.";
    return { id, label: LAYER_LABELS[id], ...(unavailable ? { unavailable } : {}) };
  });
}

type P = { x: number; y: number };

export type ScenePrimitive =
  | { kind: "point"; at: P; color: string; radius: number; dashed: boolean; alpha?: number }
  | { kind: "segment"; a: P; b: P; color: string; width: number; dashed: boolean; alpha?: number }
  | { kind: "path"; points: P[]; color: string; width: number }
  | { kind: "arc"; center: P; a: P; c: P; color: string }
  | { kind: "label"; at: P; text: string; color: string; status?: VisionStatus };

export interface SceneBanner {
  text: string;
  /** "info": a neutral difference from the ghost reference, not a judgement. */
  status: VisionStatus | "info";
}

export interface Scene {
  tMs: number;
  pose: PoseMatch["kind"];
  /** Drawn on the video, in normalized video coordinates. */
  primitives: ScenePrimitive[];
  /** Messages stacked at the top of the video (missing pose, deviations, notes). */
  banners: SceneBanner[];
  /** Small chips at the bottom of the video: rep, phase, timing, velocity. */
  chips: Array<{ text: string; status?: VisionStatus }>;
  hud: HudModel;
  markers: TimelineMarker[];
  notes: CoachAnnotation[];
  /** Ghost state at this moment, null when no ghost is on. */
  ghost: { shown: true; referenceTMs: number | null } | { shown: false; reason: string } | null;
}

const LOW_VIS = 0.2;
const MIN_VIS = 0.5;

export function buildScene(input: SceneInput, tMs: number): Scene {
  const L = input.layers;
  const prepared = input.prepared ?? prepareScene(input);
  const primitives: ScenePrimitive[] = [];
  const banners: SceneBanner[] = [];
  const chips: Scene["chips"] = [];
  const showPose = hudShowsPose(input.mode) && !!input.source;
  const match: PoseMatch = showPose && input.source ? poseAt(input.source, tMs) : { kind: "none", reason: "no_frames" };

  if (showPose && match.kind !== "none") {
    const f = match.frame;
    const degraded = match.kind === "nearest" || f.framing === "partial";
    const visOf = (n: string) => f.landmarks[n]?.visibility ?? 0;
    const shown = (n: string) => {
      const v = visOf(n);
      return f.landmarks[n] && (v >= MIN_VIS || (L.confidence && v >= LOW_VIS));
    };
    const colorFor = (v: number) => (degraded || v < MIN_VIS ? VISION_STATUS.unavailable.color : VISION_NEUTRAL);
    if (L.skeleton) {
      for (const [a, b] of JOINT_MAP_CONNECTIONS) {
        if (!shown(a) || !shown(b)) continue;
        const v = Math.min(visOf(a), visOf(b));
        primitives.push({ kind: "segment", a: f.landmarks[a], b: f.landmarks[b], color: colorFor(v), width: 3, dashed: degraded || v < MIN_VIS });
      }
    }
    if (L.landmarks) {
      for (const [name, p] of Object.entries(f.landmarks)) {
        if (!shown(name)) continue;
        const v = visOf(name);
        primitives.push({ kind: "point", at: p, color: colorFor(v), radius: 4, dashed: degraded || v < MIN_VIS });
      }
    }
    // Numbers only on a frame observed at this moment, never on a held or cut-off frame.
    if (L.angles && match.kind === "exact" && f.framing === "full" && input.source) {
      const size = { width: input.source.video.displayWidth, height: input.source.video.displayHeight };
      for (const r of readAngles(f, size, input.angleIds)) {
        if (r.arm) primitives.push({ kind: "arc", center: r.arm[1], a: r.arm[0], c: r.arm[2], color: VISION_ACCENT });
        primitives.push({ kind: "label", at: r.anchor, text: `${r.label} ${Math.round(r.deg)}°`, color: VISION_NEUTRAL });
      }
    }
    if (L.confidence) {
      if (match.kind === "nearest") banners.push({ text: `Nearest pose sample is ${Math.round(Math.abs(match.offsetMs))} ms away; angles hidden`, status: "unavailable" });
      if (f.framing === "partial") banners.push({ text: "Body partly out of frame; pose shown gray, not measured", status: "unavailable" });
    }
  } else if (showPose && L.confidence) {
    banners.push({ text: match.kind === "none" && match.reason === "gap" ? "No pose observed at this moment" : "Outside the analysed part of the clip", status: "unavailable" });
  }

  if (showPose && L.paths && input.source) {
    for (const id of input.pathIds ?? ["hip_centre"]) {
      for (const seg of movementPath(input.source, id, tMs, 2000)) {
        primitives.push({ kind: "path", points: seg.map(({ x, y }) => ({ x, y })), color: VISION_ACCENT, width: 2 });
      }
    }
  }

  let ghost: Scene["ghost"] = null;
  if (L.ghost && input.ghost && hudShowsPose(input.mode)) {
    const g = input.ghost.track.at(tMs);
    const alpha = Math.max(0.1, Math.min(1, input.ghost.opacity));
    if (g.pose) {
      const pts = g.pose.points;
      for (const [a, b] of GHOST_DRAW_LINES) {
        if (!pts[a] || !pts[b]) continue;
        primitives.push({ kind: "segment", a: pts[a], b: pts[b], color: GHOST_COLOR, width: 5, dashed: !g.pose.exact, alpha });
      }
      if (pts.nose) primitives.push({ kind: "point", at: pts.nose, color: GHOST_COLOR, radius: 7, dashed: !g.pose.exact, alpha });
      if (g.pose.caption) banners.push({ text: g.pose.caption, status: "info" });
      ghost = { shown: true, referenceTMs: g.pose.referenceTMs };
    } else {
      ghost = { shown: false, reason: g.reason };
    }
    for (const d of input.ghost.deviations ?? []) {
      if (Math.abs(d.tMs - tMs) > 600) continue;
      banners.push({ text: `Ghost: ${d.label}`, status: d.kind === "correction" ? "attention" : "info" });
    }
  }

  if (L.deviations) {
    for (const d of deviationsAt(prepared.deviations, tMs)) {
      banners.push({ text: `${VISION_STATUS[d.status].symbol} ${d.repNumber ? `Rep ${d.repNumber}: ` : ""}${d.text}`, status: d.status });
    }
  }

  const rs = repStateAt(input.record, tMs);
  if (L.reps && input.record) chips.push({ text: `Reps ${rs.completed}/${rs.total}` });
  if (L.phases && rs.phase) chips.push({ text: rs.phase.label });
  if (L.timing && input.record) {
    const el = elapsedFromOnset(input.record, tMs);
    if (el != null) chips.push({ text: `+${(el / 1000).toFixed(2)} s` });
    for (const e of eventsAt(input.record, tMs)) chips.push({ text: eventText(e), status: e.estimate ? "attention" : undefined });
  }
  if (L.velocity) for (const v of velocityReadings(input.record)) chips.push({ text: `${v.label}: ${v.text}`, status: v.calibrated ? undefined : "attention" });

  const notes = L.annotations ? annotationsAt(input.annotations ?? [], tMs) : [];
  for (const n of notes) {
    if (n.anchor) primitives.push({ kind: "label", at: n.anchor, text: n.text, color: VISION_STATUS.attention.color });
    else banners.push({ text: `Note: ${n.text}`, status: "attention" });
  }

  const hud = buildHud({ ...(input.hudExtras ?? {}), mode: input.mode, tMs, record: input.record, score: input.score, deviations: prepared.deviations });
  // First, so a short readout panel never cuts the reference's identity from an export.
  if (ghost && input.ghost?.provenance) hud.lines = [{ label: "Ghost", value: input.ghost.provenance }, ...hud.lines];
  return { tMs, pose: match.kind, primitives, banners, chips, hud, markers: prepared.markers, notes, ghost };
}
