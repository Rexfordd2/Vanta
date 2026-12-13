/** Shape of a movement profile in the measurement registry. */

import type { CameraView } from "@/lib/motion-capture/types";
import type { MetricId } from "./catalog";

export type MeasurementFamily =
  | "cyclic"
  | "acceleration"
  | "sprint"
  | "jump"
  | "landing"
  | "gait"
  | "direction_change"
  | "deceleration"
  | "device_clock";

export type ProfileGroup = "core" | "just_lift" | "apocalyptic" | "trials" | "arena";

export type ProfileInput = "stimulus" | "beats" | "bar_speed";

export interface MeasurementProfile {
  id: string;
  version: string;
  label: string;
  group: ProfileGroup;
  family: MeasurementFamily;
  /** Training-game challenge ids this profile measures. */
  challengeIds: string[];
  /** The V1 movement profile id kept for history. V1 scoring is untouched. */
  legacyMovementId: string | null;
  /** Capture profile used for sampling (src/lib/motion-capture/capture-profiles.ts). */
  captureProfileId: string | null;
  supportedViews: CameraView[];
  preferredView: CameraView;
  /** BlazePose landmark names; `side_` means either side, whichever is better seen. */
  requiredLandmarks: string[];
  equipment: Array<{ kind: "barbell" | "dumbbell" | "implement" | "load"; tracked: false; note: string }>;
  minSampleRateHz: number;
  calibration: "not_needed" | "optional_for_metres";
  startCondition: string;
  endCondition: string;
  segmentation: string;
  cyclic?: {
    point: "hip" | "shoulder";
    /** Joint for the rep angle, as [proximal, vertex, distal] without side prefix. */
    joint?: [string, string, string];
    hysteresisBl: number;
  };
  metrics: MetricId[];
  optionalInputs: ProfileInput[];
  /** Without these, the profile's timing metrics abstain. */
  requiredInputs: ProfileInput[];
  confidence: { minFramesUsed: number; minLandmarkShare: number };
  abstainWhen: string[];
  exerciseUnspecified: boolean;
  /** Things this profile must never claim from pose alone. */
  notInferred: string[];
}
