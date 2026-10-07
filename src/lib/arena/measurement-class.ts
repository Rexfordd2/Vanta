import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";
import {
  RANKED_MEASUREMENT_CLASSES,
  type ArenaMeasurementClass,
} from "@/lib/arena/types";

export type MeasurementClassInput = {
  source: ChallengeAttemptSource | "manual" | "local_device";
  /** Explicit hardware adapter. Never inferred from phone pose. */
  connectedHardware?: boolean;
  /** Coach-certified / future verified-camera contract. Off by default. */
  cameraVerified?: boolean;
  /** On-device clock, never a camera or typed score. */
  localDevice?: boolean;
};

/**
 * Phone-only analysis launches as camera_estimated.
 * Do not promote pose/velocity to camera_verified.
 */
export function resolveArenaMeasurementClass(
  input: MeasurementClassInput
): ArenaMeasurementClass {
  if (input.source === "demo" || input.source === "unavailable") {
    return "unavailable";
  }
  if (input.source === "manual") {
    return "manual";
  }
  if (input.source === "local_device" || input.localDevice) {
    return "local_device";
  }
  if (input.connectedHardware) {
    return "connected_hardware";
  }
  if (input.cameraVerified) {
    return "camera_verified";
  }
  return "camera_estimated";
}

export function isRankedMeasurementClass(
  measurementClass: ArenaMeasurementClass
): boolean {
  return RANKED_MEASUREMENT_CLASSES.includes(measurementClass);
}

export function isLeaderboardEligible(input: {
  score: number | null;
  measurementClass: ArenaMeasurementClass;
}): boolean {
  return input.score != null && isRankedMeasurementClass(input.measurementClass);
}

export function arenaMeasurementLabel(measurementClass: ArenaMeasurementClass): string {
  switch (measurementClass) {
    case "camera_verified":
      return "Verified camera";
    case "camera_estimated":
      return "Phone camera estimate";
    case "connected_hardware":
      return "Connected hardware";
    case "local_device":
      return "This phone's clock";
    case "manual":
      return "Manual entry";
    case "unavailable":
      return "Not measured";
    default:
      return "Not measured";
  }
}
