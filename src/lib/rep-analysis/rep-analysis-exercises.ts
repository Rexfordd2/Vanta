/**
 * Rep Analysis: what the view may show for each Grade exercise.
 *
 * Nothing here is a physiological threshold. Each entry only says which
 * existing phase events bound the timing numbers, which body points the
 * travel graph follows, which joints are listed, and from which views a
 * centimetre conversion holds. Availability itself comes from the live coach
 * readiness table (live-coach-exercises.ts): an exercise is offered only where
 * the live coach is experimental or better, from its cue angles.
 */

import { getLiveCoachAvailability, type LiveCoachAvailability } from "@/lib/capture/live-coach-exercises";
import { getJointMapMovementContract } from "@/modules/joint-map/movement-contracts";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";

export type RepJointKind = "angle" | "lean" | "travel";

export interface RepJointDefinition {
  id: string;
  label: string;
  kind: RepJointKind;
  /** Landmarks used, in order. Angles: [end, vertex, end]. Lean: [top, bottom]. */
  points: readonly string[];
  /** Mirror for the other side; the side with better visibility is used. */
  mirror?: readonly string[];
  /** Where the numbered marker sits on the body. */
  anchor: string;
}

export interface RepTimingDefinition {
  /** Label and phase ids that bound it. Null when the exercise has no such part. */
  lowering: { label: string; from: string; to: string } | null;
  pause: { label: string; from: string; to: string } | null;
  lift: { label: string; from: string; to: string } | null;
}

export interface RepAnalysisExercise {
  movementId: MovementId;
  title: string;
  /** What the travel graph follows, in plain words. */
  travelLabel: string;
  /** Landmarks averaged into the tracked point (hip centre). */
  travelPoints: readonly string[];
  timing: RepTimingDefinition;
  joints: readonly RepJointDefinition[];
  /**
   * Views where a centimetre conversion from the athlete's height holds: the
   * camera faces the movement plane square on, so vertical pixels map to
   * vertical distance. Oblique views show relative values instead.
   */
  cmViews: readonly AnalysisCameraAngle[];
}

const HIP_CENTRE = ["left_hip", "right_hip"] as const;

const KNEE: RepJointDefinition = {
  id: "knee",
  label: "Knee angle",
  kind: "angle",
  points: ["left_hip", "left_knee", "left_ankle"],
  mirror: ["right_hip", "right_knee", "right_ankle"],
  anchor: "left_knee",
};

const HIP: RepJointDefinition = {
  id: "hip",
  label: "Hip angle",
  kind: "angle",
  points: ["left_shoulder", "left_hip", "left_knee"],
  mirror: ["right_shoulder", "right_hip", "right_knee"],
  anchor: "left_hip",
};

const TRUNK: RepJointDefinition = {
  id: "trunk",
  label: "Trunk lean from upright",
  kind: "lean",
  points: ["left_shoulder", "left_hip"],
  mirror: ["right_shoulder", "right_hip"],
  anchor: "left_shoulder",
};

const HIPS_TRAVEL: RepJointDefinition = {
  id: "hips_travel",
  label: "Hips vs start",
  kind: "travel",
  points: [...HIP_CENTRE],
  anchor: "right_hip",
};

export const REP_ANALYSIS_EXERCISES: Partial<Record<MovementId, RepAnalysisExercise>> = {
  "basic-jump-takeoff": {
    movementId: "basic-jump-takeoff",
    title: "Jump takeoff",
    travelLabel: "How far the hips moved",
    travelPoints: HIP_CENTRE,
    timing: {
      lowering: { label: "Dip time", from: "countermovement", to: "reversal" },
      pause: { label: "Pause at the bottom", from: "reversal", to: "propulsion" },
      lift: { label: "Drive time", from: "propulsion", to: "takeoff" },
    },
    joints: [KNEE, HIP, TRUNK, HIPS_TRAVEL],
    cmViews: ["side", "front"],
  },
  "landing-mechanics": {
    movementId: "landing-mechanics",
    title: "Landing",
    travelLabel: "How far the hips dropped",
    travelPoints: HIP_CENTRE,
    timing: {
      lowering: { label: "Absorb time", from: "initial_contact", to: "peak_absorption" },
      pause: { label: "Settle time", from: "peak_absorption", to: "stabilization" },
      lift: null,
    },
    joints: [
      { ...KNEE, id: "left_knee", label: "Left knee angle", mirror: undefined, anchor: "left_knee" },
      {
        ...KNEE,
        id: "right_knee",
        label: "Right knee angle",
        points: ["right_hip", "right_knee", "right_ankle"],
        mirror: undefined,
        anchor: "right_knee",
      },
      TRUNK,
      { ...HIPS_TRAVEL, label: "Hip drop vs start" },
    ],
    cmViews: ["side", "front"],
  },
};

export function getRepAnalysisExercise(movementId: MovementId): RepAnalysisExercise | null {
  return REP_ANALYSIS_EXERCISES[movementId] ?? null;
}

/** Phases come straight from the existing joint-map movement contract. */
export function getRepAnalysisPhases(movementId: MovementId): { id: string; label: string }[] {
  return getJointMapMovementContract(movementId).phases.map((phase) => ({ id: phase.id, label: phase.label }));
}

export type RepAnalysisAvailability =
  | LiveCoachAvailability
  | { available: false; reason: "no_rep_analysis"; message: string };

/**
 * Offered only where the live coach is experimental or better, from the same
 * cue angles, and where this view has a definition for the exercise.
 */
export function getRepAnalysisAvailability(options: {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  experimentalAllowed: boolean;
}): RepAnalysisAvailability {
  const live = getLiveCoachAvailability(options);
  if (!live.available) {
    return {
      ...live,
      message: live.message.replace("Live feedback", "Rep analysis").replace(" Your recorded clip is still graded.", ""),
    };
  }
  if (!getRepAnalysisExercise(options.movementId)) {
    return { available: false, reason: "no_rep_analysis", message: "Rep analysis isn't available for this exercise yet." };
  }
  return live;
}

export function cmAllowedForView(exercise: RepAnalysisExercise, cameraAngle: AnalysisCameraAngle): boolean {
  return exercise.cmViews.includes(cameraAngle);
}
