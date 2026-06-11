import type { JointMapPoseSnapshot } from "@/lib/capture/capture-joint-map";
import type { AnalysisCameraAngle } from "@/types/analysis";

export type ReadinessStatus = "good" | "warning" | "bad" | "checking";

export type ReadinessIndicatorId =
  | "full_body"
  | "centered"
  | "lighting"
  | "stable"
  | "angle"
  | "distance"
  | "motion"
  | "rhythm";

export interface ReadinessIndicator {
  id: ReadinessIndicatorId;
  label: string;
  status: ReadinessStatus;
  helperText?: string;
}

export type ReadinessOverall = "good" | "warning" | "bad" | "checking";

export interface CaptureReadinessSnapshot {
  indicators: ReadinessIndicator[];
  overall: ReadinessOverall;
  poorReasons: string[];
  isExtremelyBad: boolean;
}

export interface CaptureReadinessInput {
  cameraAngle: AnalysisCameraAngle;
  isRecording: boolean;
  /** Mean luma 0–255 from frame sampling; null before first sample. */
  brightness: number | null;
  /** Normalized motion 0–1 from consecutive frame diff; null before second frame. */
  motionLevel: number | null;
  /** Normalized stability 0–1 (1 = very stable); null before samples. */
  stability: number | null;
  rhythmEnabled: boolean;
  rhythmActive: boolean;
  /** True when metronome sound is unlocked and audible (not merely running). */
  rhythmSoundActive?: boolean;
  videoReady: boolean;
  /** Live joint-map pose assessment when available. */
  poseSnapshot?: JointMapPoseSnapshot | null;
}

const BRIGHTNESS_GOOD_MIN = 55;
const BRIGHTNESS_WARN_MIN = 35;
const MOTION_DETECT_MIN = 0.012;
const STABILITY_GOOD_MIN = 0.82;
const STABILITY_WARN_MIN = 0.65;

/** Downsampled luma mean from an RGBA buffer (0–255). */
export function estimateBrightnessFromImageData(data: ImageData): number {
  const { data: px, width, height } = data;
  const step = Math.max(4, Math.floor((width * height) / 4096) * 4);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < px.length; i += step) {
    const r = px[i] ?? 0;
    const g = px[i + 1] ?? 0;
    const b = px[i + 2] ?? 0;
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    count += 1;
  }
  return count > 0 ? sum / count : 0;
}

/** Normalized mean absolute diff between two same-size RGBA buffers (0–1). */
export function estimateMotionFromImageData(prev: ImageData, curr: ImageData): number {
  if (prev.width !== curr.width || prev.height !== curr.height) return 0;
  const a = prev.data;
  const b = curr.data;
  const step = Math.max(4, Math.floor((prev.width * prev.height) / 2048) * 4);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < a.length; i += step) {
    const lumaA = 0.2126 * (a[i] ?? 0) + 0.7152 * (a[i + 1] ?? 0) + 0.0722 * (a[i + 2] ?? 0);
    const lumaB = 0.2126 * (b[i] ?? 0) + 0.7152 * (b[i + 1] ?? 0) + 0.0722 * (b[i + 2] ?? 0);
    sum += Math.abs(lumaA - lumaB) / 255;
    count += 1;
  }
  return count > 0 ? sum / count : 0;
}

/** Stability is inverse of motion when not actively exercising (preflight). */
export function estimateStabilityFromMotion(motionLevel: number): number {
  return Math.max(0, Math.min(1, 1 - motionLevel * 8));
}

function lightingIndicator(brightness: number | null): ReadinessIndicator {
  if (brightness == null) {
    return {
      id: "lighting",
      label: "Good lighting",
      status: "checking",
      helperText: "Sampling preview…",
    };
  }
  if (brightness >= BRIGHTNESS_GOOD_MIN) {
    return { id: "lighting", label: "Good lighting", status: "good" };
  }
  if (brightness >= BRIGHTNESS_WARN_MIN) {
    return {
      id: "lighting",
      label: "Good lighting",
      status: "warning",
      helperText: "Improve lighting — silhouette/low light can reduce grading confidence.",
    };
  }
  return {
    id: "lighting",
    label: "Good lighting",
    status: "bad",
    helperText: "Improve lighting — silhouette/low light can reduce grading confidence.",
  };
}

function angleIndicator(angle: AnalysisCameraAngle): ReadinessIndicator {
  if (angle === "side" || angle === "rear_45") {
    return { id: "angle", label: "Correct angle", status: "good" };
  }
  if (angle === "front") {
    return {
      id: "angle",
      label: "Correct angle",
      status: "warning",
      helperText: "Use side angle for most lifts.",
    };
  }
  return {
    id: "angle",
    label: "Correct angle",
    status: "checking",
    helperText: "Side or 45° rear works best for most movements.",
  };
}

function fullBodyIndicator(
  videoReady: boolean,
  isRecording: boolean,
  motionLevel: number | null,
  poseSnapshot?: JointMapPoseSnapshot | null
): ReadinessIndicator {
  if (!videoReady) {
    return {
      id: "full_body",
      label: "Full body visible",
      status: "checking",
      helperText: "Make sure your whole body is visible before starting.",
    };
  }
  if (poseSnapshot && poseSnapshot.landmarks != null) {
    if (poseSnapshot.fullBodyVisible) {
      return { id: "full_body", label: "Full body visible", status: "good" };
    }
    if (poseSnapshot.headTorsoHipsVisible) {
      return {
        id: "full_body",
        label: "Full body visible",
        status: "warning",
        helperText: "Step back until ankles and shoulders are visible.",
      };
    }
    return {
      id: "full_body",
      label: "Full body visible",
      status: poseSnapshot.visibleJointCount >= 2 ? "warning" : "bad",
      helperText: "Camera sees partial body only.",
    };
  }
  if (!isRecording) {
    return {
      id: "full_body",
      label: "Full body visible",
      status: "checking",
      helperText: "Make sure your whole body is visible before starting.",
    };
  }
  if (motionLevel != null && motionLevel >= MOTION_DETECT_MIN) {
    return { id: "full_body", label: "Full body visible", status: "good" };
  }
  return {
    id: "full_body",
    label: "Full body visible",
    status: "warning",
    helperText: "Make sure your whole body is visible before starting.",
  };
}

function centeredIndicator(
  videoReady: boolean,
  poseSnapshot?: JointMapPoseSnapshot | null
): ReadinessIndicator {
  if (!videoReady) {
    return { id: "centered", label: "Athlete centered", status: "checking" };
  }
  if (poseSnapshot && poseSnapshot.landmarks != null) {
    if (poseSnapshot.centered) {
      return { id: "centered", label: "Athlete centered", status: "good" };
    }
    return {
      id: "centered",
      label: "Athlete centered",
      status: "warning",
      helperText: "Center your body inside the guide.",
    };
  }
  return {
    id: "centered",
    label: "Athlete centered",
    status: "checking",
    helperText: "Stand in the middle of the frame.",
  };
}

function stableIndicator(stability: number | null): ReadinessIndicator {
  if (stability == null) {
    return { id: "stable", label: "Camera stable", status: "checking", helperText: "Keep camera stable." };
  }
  if (stability >= STABILITY_GOOD_MIN) {
    return { id: "stable", label: "Camera stable", status: "good" };
  }
  if (stability >= STABILITY_WARN_MIN) {
    return {
      id: "stable",
      label: "Camera stable",
      status: "warning",
      helperText: "Keep camera stable.",
    };
  }
  return {
    id: "stable",
    label: "Camera stable",
    status: "bad",
    helperText: "Keep camera stable.",
  };
}

function distanceIndicator(
  brightness: number | null,
  motionLevel: number | null,
  isRecording: boolean,
  poseSnapshot?: JointMapPoseSnapshot | null
): ReadinessIndicator {
  if (poseSnapshot?.tooClose) {
    return {
      id: "distance",
      label: "Enough distance",
      status: "warning",
      helperText: "Move farther back — full body needs to stay in frame.",
    };
  }
  if (poseSnapshot?.fullBodyVisible) {
    return { id: "distance", label: "Enough distance", status: "good" };
  }
  if (!isRecording || brightness == null) {
    return {
      id: "distance",
      label: "Enough distance",
      status: "checking",
      helperText: "Move farther back — full body needs to stay in frame.",
    };
  }
  if (motionLevel != null && motionLevel > 0.08 && brightness > 90) {
    return {
      id: "distance",
      label: "Enough distance",
      status: "warning",
      helperText: "Move farther back — full body needs to stay in frame.",
    };
  }
  return { id: "distance", label: "Enough distance", status: "good" };
}

function motionIndicator(isRecording: boolean, motionLevel: number | null): ReadinessIndicator {
  if (!isRecording) {
    return {
      id: "motion",
      label: "Movement visible",
      status: "checking",
      helperText: "Start moving once recording begins.",
    };
  }
  if (motionLevel == null) {
    return { id: "motion", label: "Movement visible", status: "checking" };
  }
  if (motionLevel >= MOTION_DETECT_MIN) {
    return { id: "motion", label: "Movement visible", status: "good" };
  }
  return {
    id: "motion",
    label: "Movement visible",
    status: "warning",
    helperText: "No clear movement detected yet — perform your reps in frame.",
  };
}

function rhythmIndicator(
  rhythmEnabled: boolean,
  rhythmActive: boolean,
  rhythmSoundActive?: boolean
): ReadinessIndicator | null {
  if (!rhythmEnabled) return null;
  if (rhythmActive && rhythmSoundActive) {
    return { id: "rhythm", label: "BPM/audio active", status: "good" };
  }
  if (rhythmActive) {
    return {
      id: "rhythm",
      label: "BPM/audio active",
      status: "warning",
      helperText: "Enable sound in settings if rhythm mode is on.",
    };
  }
  return {
    id: "rhythm",
    label: "BPM/audio active",
    status: "warning",
    helperText: "Enable metronome cues if rhythm mode is on.",
  };
}

function deriveOverall(indicators: ReadinessIndicator[]): ReadinessOverall {
  if (indicators.some((i) => i.status === "bad")) return "bad";
  if (indicators.some((i) => i.status === "checking")) return "checking";
  if (indicators.some((i) => i.status === "warning")) return "warning";
  return "good";
}

function collectPoorReasons(indicators: ReadinessIndicator[]): string[] {
  return indicators
    .filter((i) => i.status === "bad" || i.status === "warning")
    .map((i) => i.helperText ?? i.label)
    .filter(Boolean);
}

/**
 * Lightweight preflight assessment — does not claim pose precision.
 * Uses brightness, motion, stability, and selected camera angle heuristics.
 */
export function assessCaptureReadiness(input: CaptureReadinessInput): CaptureReadinessSnapshot {
  const stability =
    input.stability ??
    (input.motionLevel != null ? estimateStabilityFromMotion(input.motionLevel) : null);

  const indicators: ReadinessIndicator[] = [
    fullBodyIndicator(
      input.videoReady,
      input.isRecording,
      input.motionLevel,
      input.poseSnapshot
    ),
    centeredIndicator(input.videoReady, input.poseSnapshot),
    lightingIndicator(input.brightness),
    stableIndicator(stability),
    angleIndicator(input.cameraAngle),
    distanceIndicator(
      input.brightness,
      input.motionLevel,
      input.isRecording,
      input.poseSnapshot
    ),
    motionIndicator(input.isRecording, input.motionLevel),
  ];

  const rhythm = rhythmIndicator(
    input.rhythmEnabled,
    input.rhythmActive,
    input.rhythmSoundActive
  );
  if (rhythm) indicators.push(rhythm);

  const overall = deriveOverall(indicators);
  const poorReasons = collectPoorReasons(indicators);

  const lightingBad = indicators.find((i) => i.id === "lighting")?.status === "bad";
  const stableBad = indicators.find((i) => i.id === "stable")?.status === "bad";
  const isExtremelyBad = Boolean(lightingBad && stableBad);

  return { indicators, overall, poorReasons, isExtremelyBad };
}

/** Sample current video frame brightness; returns null if video not ready. */
export function sampleVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): { brightness: number; imageData: ImageData } | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  const w = Math.min(160, video.videoWidth);
  const h = Math.min(120, video.videoHeight);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  return { brightness: estimateBrightnessFromImageData(imageData), imageData };
}

export const READINESS_HELPER_COPY = {
  distance: "Move farther back — full body needs to stay in frame.",
  lighting: "Improve lighting — silhouette/low light can reduce grading confidence.",
  angle: "Use side angle for most lifts.",
  stable: "Keep camera stable.",
  fullBody: "Make sure your whole body is visible before starting.",
} as const;
