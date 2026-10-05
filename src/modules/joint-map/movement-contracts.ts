import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { MovementId } from "@/types/movements";
import type { JointMapMovementContract } from "./types";

export const JOINT_MAP_MOVEMENT_CONTRACTS: Record<
  MovementId,
  JointMapMovementContract
> = {
  "first-step-acceleration": {
    movementId: "first-step-acceleration",
    primaryMeasurementTier: "single_view_2d",
    requiredLandmarks: [
      "left_shoulder",
      "right_shoulder",
      "left_wrist",
      "right_wrist",
      "left_hip",
      "right_hip",
      "left_knee",
      "right_knee",
      "left_ankle",
      "right_ankle",
    ],
    phases: [
      { id: "set", label: "Set" },
      { id: "first_movement", label: "First movement" },
      { id: "launch", label: "Launch / toe-off" },
      { id: "first_contact", label: "First contact" },
    ],
    minimumFrames: MIN_FRAMES_REQUIRED,
    minimumTemporalSpanMs: 120,
  },
  "sprint-mechanics": {
    movementId: "sprint-mechanics",
    primaryMeasurementTier: "single_view_2d",
    requiredLandmarks: [
      "left_shoulder",
      "right_shoulder",
      "left_elbow",
      "right_elbow",
      "left_wrist",
      "right_wrist",
      "left_hip",
      "right_hip",
      "left_knee",
      "right_knee",
      "left_ankle",
      "right_ankle",
    ],
    phases: [
      { id: "contact", label: "Contact" },
      { id: "stance", label: "Stance" },
      { id: "toe_off", label: "Toe-off" },
      { id: "swing", label: "Swing / frontside" },
      { id: "next_contact", label: "Next contact" },
    ],
    minimumFrames: MIN_FRAMES_REQUIRED,
    minimumTemporalSpanMs: 120,
  },
  "basic-jump-takeoff": {
    movementId: "basic-jump-takeoff",
    primaryMeasurementTier: "single_view_2d",
    requiredLandmarks: [
      "left_shoulder",
      "right_shoulder",
      "left_wrist",
      "right_wrist",
      "left_hip",
      "right_hip",
      "left_knee",
      "right_knee",
      "left_ankle",
      "right_ankle",
    ],
    phases: [
      { id: "countermovement", label: "Countermovement" },
      { id: "reversal", label: "Reversal" },
      { id: "propulsion", label: "Propulsion" },
      { id: "takeoff", label: "Takeoff" },
    ],
    minimumFrames: MIN_FRAMES_REQUIRED,
    minimumTemporalSpanMs: 120,
  },
  "landing-mechanics": {
    movementId: "landing-mechanics",
    primaryMeasurementTier: "single_view_2d",
    requiredLandmarks: [
      "left_shoulder",
      "right_shoulder",
      "left_hip",
      "right_hip",
      "left_knee",
      "right_knee",
      "left_ankle",
      "right_ankle",
      "left_heel",
      "right_heel",
      "left_foot_index",
      "right_foot_index",
    ],
    phases: [
      { id: "pre_contact", label: "Pre-contact" },
      { id: "initial_contact", label: "Initial contact" },
      { id: "peak_absorption", label: "Peak absorption" },
      { id: "stabilization", label: "Stabilization" },
    ],
    minimumFrames: MIN_FRAMES_REQUIRED,
    minimumTemporalSpanMs: 120,
  },
};

export function getJointMapMovementContract(
  movementId: MovementId
): JointMapMovementContract {
  return JOINT_MAP_MOVEMENT_CONTRACTS[movementId];
}
