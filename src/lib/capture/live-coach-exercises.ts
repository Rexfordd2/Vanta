/**
 * Live coach exercise readiness: which Grade exercises may give live feedback.
 *
 * Nothing here is a physiological threshold. Each entry only says whether the
 * live coach may speak for an exercise, from which camera angles, and what
 * still has to be shown on real phones before that feedback can be trusted.
 *
 * Validation status today: no exercise is validated. Two exercises are
 * experimental candidates. Their feedback stays off unless the experimental
 * switch is on as well as the live coach switch, and both are off by default
 * and never meant for production until docs/camera/live-coach-engine.md lists
 * the physical device evidence for that exercise.
 */

import { getJointMapMovementContract } from "@/modules/joint-map/movement-contracts";
import { getJointMapCameraPolicy } from "@/modules/joint-map/observability";
import type { AnalysisCameraAngle } from "@/types/analysis";
import { MOVEMENT_IDS, type MovementId } from "@/types/movements";

export type LiveCoachValidation =
  /** Physical device evidence for live feedback accuracy is on record. None yet. */
  | "validated"
  /** Architecture and synthetic tests only. Feedback needs the experimental switch. */
  | "experimental"
  /** Not offered for live feedback. */
  | "unavailable";

export interface LiveCoachExerciseReadiness {
  movementId: MovementId;
  validation: LiveCoachValidation;
  /** Camera angles the live coach may cue from: the exercise's preferred, fully scored views only. */
  cueAngles: readonly AnalysisCameraAngle[];
  /** Why this exercise has the status it has, in plain words for the athlete. */
  athleteReason: string;
  /** Why, for the team (docs and tests). */
  rationale: string;
}

export const LIVE_COACH_EXERCISES: Record<MovementId, LiveCoachExerciseReadiness> = {
  "basic-jump-takeoff": {
    movementId: "basic-jump-takeoff",
    validation: "experimental",
    cueAngles: ["side"],
    athleteReason: "Live feedback for this exercise is experimental.",
    rationale:
      "Done in place, so the whole body stays in a still phone's view. Side view is the analyzer's preferred, fully scored angle. Phase segmentation finds a full countermovement to takeoff, so cues can wait for a whole rep. Collapse Runner's jump input uses the same pose points, but that only shows a jump is seen, not that takeoff faults are judged correctly live.",
  },
  "landing-mechanics": {
    movementId: "landing-mechanics",
    validation: "experimental",
    cueAngles: ["front_45"],
    athleteReason: "Live feedback for this exercise is experimental.",
    rationale:
      "Done in place, with fewer required points (no arms). Front 45 is the preferred, fully scored angle. Phase segmentation finds contact through stabilization. Side view is a fallback in the analyzer, so the live coach stays silent there until a phone test shows it holds up.",
  },
  "first-step-acceleration": {
    movementId: "first-step-acceleration",
    validation: "unavailable",
    cueAngles: [],
    athleteReason: "Live feedback isn't available for this exercise yet. Your recorded clip is still graded.",
    rationale:
      "The athlete travels out of a still phone's view within a step or two, and the start is a single short event, so a live window rarely holds a full rep with every required point visible.",
  },
  "sprint-mechanics": {
    movementId: "sprint-mechanics",
    validation: "unavailable",
    cueAngles: [],
    athleteReason: "Live feedback isn't available for this exercise yet. Your recorded clip is still graded.",
    rationale:
      "Sprinting crosses the frame quickly from a still phone, motion blur is high, and a full foot cycle is rarely seen live. Feedback mid-sprint is also a poor time to read a screen.",
  },
};

export function getLiveCoachReadiness(movementId: MovementId): LiveCoachExerciseReadiness {
  return LIVE_COACH_EXERCISES[movementId];
}

const ANGLE_LABELS: Record<AnalysisCameraAngle, string> = {
  front: "front",
  front_45: "front 45",
  side: "side",
  rear: "rear",
  rear_45: "rear 45",
  three_quarter: "three-quarter",
};

export type LiveCoachAvailability =
  | { available: true; validation: "validated" | "experimental" }
  | {
      available: false;
      reason: "exercise_unavailable" | "experimental_off" | "camera_angle";
      message: string;
    };

/**
 * Whether the live coach may give feedback for this exercise and angle.
 * Unvalidated exercises need the experimental switch; every exercise needs one
 * of its cue angles, which must also be a preferred, fully scored policy.
 */
export function getLiveCoachAvailability(options: {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  experimentalAllowed: boolean;
}): LiveCoachAvailability {
  const readiness = getLiveCoachReadiness(options.movementId);
  if (!readiness || readiness.validation === "unavailable") {
    return {
      available: false,
      reason: "exercise_unavailable",
      message:
        readiness?.athleteReason ??
        "Live feedback isn't available for this exercise yet. Your recorded clip is still graded.",
    };
  }
  if (readiness.validation === "experimental" && !options.experimentalAllowed) {
    return {
      available: false,
      reason: "experimental_off",
      message: "Live feedback for this exercise is still being tested. Your recorded clip is still graded.",
    };
  }
  const policy = getJointMapCameraPolicy(options.movementId, options.cameraAngle);
  const angleOk =
    readiness.cueAngles.includes(options.cameraAngle) &&
    policy?.support === "preferred" &&
    policy.scoringSupport === "full";
  if (!angleOk) {
    const labels = readiness.cueAngles.map((angle) => ANGLE_LABELS[angle]).join(" or ");
    return {
      available: false,
      reason: "camera_angle",
      message: `Live feedback needs the ${labels} view for this exercise.`,
    };
  }
  return { available: true, validation: readiness.validation };
}

/** The required landmarks come straight from the existing joint-map movement contract. */
export function getLiveCoachRequiredLandmarks(movementId: MovementId): readonly string[] {
  return getJointMapMovementContract(movementId).requiredLandmarks;
}

export function listLiveCoachExercises(): LiveCoachExerciseReadiness[] {
  return MOVEMENT_IDS.map((id) => LIVE_COACH_EXERCISES[id]);
}
