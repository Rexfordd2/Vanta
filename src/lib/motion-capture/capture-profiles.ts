/**
 * Capture-observability profiles: what each capture target needs from the camera
 * and from temporal sampling. These are NOT scoring profiles and never change a score.
 *
 * Every numeric requirement here is provisional engineering guidance pending the
 * labeled-corpus validation required by docs/VANTA_CV_VALIDATION_MATRIX.md.
 */

import type { AnatomicalRegion, CameraView, MotionClass } from "@/lib/motion-capture/types";

export interface CaptureProfile {
  id: string;
  label: string;
  motionClass: MotionClass;
  /** Below this effective rate inside dense windows, the capture is flagged as under-sampled. */
  minUsefulRateHz: number;
  /** Planner target inside motion windows (capped by source frame rate and device budget). */
  targetDenseRateHz: number;
  /** Whole-clip scan rate used to locate motion. */
  coarseRateHz: number;
  requiredRegions: readonly AnatomicalRegion[];
  supportedViews: readonly CameraView[];
  preferredView: CameraView;
  /** False when the measurement is not camera-based (e.g. React device-clock timing). */
  cameraBased: boolean;
  validationStatus: "provisional";
}

const LOWER = ["hips", "knees", "ankles", "heels_toes"] as const;
const FULL_BODY = [
  "head_neck",
  "shoulders",
  "elbows",
  "wrists_hands",
  "torso",
  "hips",
  "knees",
  "ankles",
  "heels_toes",
] as const;

function p(
  id: string,
  label: string,
  motionClass: MotionClass,
  rates: { min: number; dense: number; coarse: number },
  requiredRegions: readonly AnatomicalRegion[],
  supportedViews: readonly CameraView[],
  preferredView: CameraView,
  cameraBased = true
): CaptureProfile {
  return {
    id,
    label,
    motionClass,
    minUsefulRateHz: rates.min,
    targetDenseRateHz: rates.dense,
    coarseRateHz: rates.coarse,
    requiredRegions,
    supportedViews,
    preferredView,
    cameraBased,
    validationStatus: "provisional",
  };
}

const EXPLOSIVE = { min: 24, dense: 60, coarse: 6 };
const DYNAMIC = { min: 15, dense: 30, coarse: 6 };
const CONTROLLED = { min: 10, dense: 20, coarse: 5 };

/**
 * Keyed by V1 movement id, or `exercise:<exerciseType>` for training-game exercise types
 * (see src/lib/game/challenge-movement-map.ts). Capture requirements follow the actual
 * exercise, not its interim scoring proxy.
 */
export const CAPTURE_PROFILES: Record<string, CaptureProfile> = {
  "first-step-acceleration": p(
    "first-step-acceleration",
    "First-step acceleration",
    "explosive",
    EXPLOSIVE,
    ["shoulders", "torso", ...LOWER],
    ["sagittal", "oblique"],
    "sagittal"
  ),
  "sprint-mechanics": p(
    "sprint-mechanics",
    "Sprint mechanics",
    "explosive",
    EXPLOSIVE,
    ["shoulders", "elbows", "torso", ...LOWER],
    ["sagittal"],
    "sagittal"
  ),
  "basic-jump-takeoff": p(
    "basic-jump-takeoff",
    "Basic jump takeoff",
    "explosive",
    EXPLOSIVE,
    ["shoulders", "torso", ...LOWER],
    ["sagittal", "oblique", "frontal"],
    "sagittal"
  ),
  "landing-mechanics": p(
    "landing-mechanics",
    "Landing mechanics",
    "explosive",
    EXPLOSIVE,
    ["torso", ...LOWER],
    ["frontal", "sagittal", "oblique"],
    "frontal"
  ),
  "exercise:squat": p(
    "exercise:squat",
    "Squat",
    "controlled",
    CONTROLLED,
    ["shoulders", "torso", ...LOWER],
    ["sagittal", "oblique", "frontal"],
    "sagittal"
  ),
  "exercise:push_up": p(
    "exercise:push_up",
    "Push-up",
    "controlled",
    CONTROLLED,
    ["shoulders", "elbows", "wrists_hands", "torso", "hips", "knees", "ankles"],
    ["sagittal"],
    "sagittal"
  ),
  "exercise:lunge": p(
    "exercise:lunge",
    "Lunge",
    "controlled",
    CONTROLLED,
    ["torso", ...LOWER],
    ["sagittal", "oblique", "frontal"],
    "sagittal"
  ),
  "exercise:jump": p(
    "exercise:jump",
    "Jump",
    "explosive",
    EXPLOSIVE,
    ["shoulders", "torso", ...LOWER],
    ["sagittal", "oblique", "frontal"],
    "sagittal"
  ),
  "exercise:custom_combo": p(
    "exercise:custom_combo",
    "Athletic warmup combo",
    "dynamic",
    DYNAMIC,
    FULL_BODY,
    ["sagittal", "oblique", "frontal"],
    "oblique"
  ),
  "exercise:sprint": p(
    "exercise:sprint",
    "Sprint / first step",
    "explosive",
    EXPLOSIVE,
    ["shoulders", "torso", ...LOWER],
    ["sagittal", "oblique"],
    "sagittal"
  ),
  "exercise:carry": p(
    "exercise:carry",
    "Carry",
    "dynamic",
    DYNAMIC,
    ["shoulders", "wrists_hands", "torso", ...LOWER],
    ["sagittal", "frontal", "oblique"],
    "sagittal"
  ),
  "exercise:loaded_carry": p(
    "exercise:loaded_carry",
    "Loaded carry",
    "dynamic",
    DYNAMIC,
    ["shoulders", "wrists_hands", "torso", ...LOWER],
    ["sagittal", "frontal", "oblique"],
    "sagittal"
  ),
  "exercise:agility": p(
    "exercise:agility",
    "Agility / change of direction",
    "explosive",
    EXPLOSIVE,
    ["torso", ...LOWER],
    ["frontal", "oblique", "sagittal"],
    "oblique"
  ),
  "exercise:strength_endurance": p(
    "exercise:strength_endurance",
    "Strength-endurance repetitions",
    "controlled",
    CONTROLLED,
    FULL_BODY,
    ["sagittal", "oblique", "frontal"],
    "sagittal"
  ),
  "exercise:deceleration": p(
    "exercise:deceleration",
    "Deceleration",
    "explosive",
    EXPLOSIVE,
    ["torso", ...LOWER],
    ["sagittal", "oblique", "frontal"],
    "sagittal"
  ),
  /** Arena React: device-clock timing. Video, if any, is supplementary and never timed. */
  "arena:react": p(
    "arena:react",
    "React (device clock)",
    "explosive",
    EXPLOSIVE,
    [],
    [],
    "unknown",
    false
  ),
};

export const DEFAULT_CAPTURE_PROFILE_ID = "first-step-acceleration";

export function resolveCaptureProfile(input: {
  movementId?: string | null;
  exerciseType?: string | null;
}): CaptureProfile {
  if (input.exerciseType) {
    const byExercise = CAPTURE_PROFILES[`exercise:${input.exerciseType}`];
    if (byExercise) return byExercise;
  }
  if (input.movementId && CAPTURE_PROFILES[input.movementId]) {
    return CAPTURE_PROFILES[input.movementId]!;
  }
  return CAPTURE_PROFILES[DEFAULT_CAPTURE_PROFILE_ID]!;
}

/** Map the app's camera-angle vocabulary to a capture view. */
export function cameraViewFromAngle(angle: string | null | undefined): CameraView {
  switch (angle) {
    case "side":
      return "sagittal";
    case "front":
    case "rear":
      return "frontal";
    case "front_45":
    case "rear_45":
    case "three_quarter":
      return "oblique";
    default:
      return "unknown";
  }
}

export function isViewSupported(profile: CaptureProfile, view: CameraView): boolean {
  if (view === "unknown") return true;
  return profile.supportedViews.includes(view);
}
