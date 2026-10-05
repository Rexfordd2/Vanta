import {
  BASIC_JUMP_TAKEOFF_CAMERA_ANGLES,
  FIRST_STEP_ACCELERATION_CAMERA_ANGLES,
  LANDING_MECHANICS_CAMERA_ANGLES,
  SPRINT_MECHANICS_CAMERA_ANGLES,
} from "@/modules/movements";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import { MEASUREMENT_TIERS } from "./principles";
import type {
  JointMapCaptureAssessment,
  JointMapCaptureInput,
  MeasurementTier,
  MeasurementTierRequest,
} from "./types";

type CameraPolicy = {
  id: string;
  support: "preferred" | "fallback" | "low-confidence";
  scoringSupport: "full" | "limited";
};

const CAMERA_POLICIES: Record<MovementId, readonly CameraPolicy[]> = {
  "first-step-acceleration": FIRST_STEP_ACCELERATION_CAMERA_ANGLES,
  "sprint-mechanics": SPRINT_MECHANICS_CAMERA_ANGLES,
  "basic-jump-takeoff": BASIC_JUMP_TAKEOFF_CAMERA_ANGLES,
  "landing-mechanics": LANDING_MECHANICS_CAMERA_ANGLES,
};

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function getCameraPolicy(
  movementId: MovementId,
  cameraAngle?: AnalysisCameraAngle
): CameraPolicy | null {
  if (!cameraAngle) return null;
  return CAMERA_POLICIES[movementId].find((policy) => policy.id === cameraAngle) ?? null;
}

function frameMeanVisibility(frame: JointMapCaptureInput["frames"][number]): number {
  const points = Object.values(frame.landmarks);
  if (points.length === 0) return 0;
  return points.reduce((sum, point) => sum + (point.visibility ?? 0.5), 0) / points.length;
}

function meanLandmarkVisibility(input: JointMapCaptureInput): number {
  if (input.frames.length === 0) return 0;
  const mean =
    input.frames.reduce((sum, frame) => sum + frameMeanVisibility(frame), 0) /
    input.frames.length;
  return clamp(mean * 100);
}

function temporalStats(input: JointMapCaptureInput): {
  spanMs: number;
  approximateSamplingHz: number | null;
} {
  if (input.frames.length < 2) {
    return { spanMs: 0, approximateSamplingHz: null };
  }

  const timestamps = input.frames
    .map((frame) => frame.timestampMs)
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);

  if (timestamps.length < 2) {
    return { spanMs: 0, approximateSamplingHz: null };
  }

  const spanMs = Math.max(0, timestamps[timestamps.length - 1]! - timestamps[0]!);
  const approximateSamplingHz =
    spanMs > 0 ? Math.round(((timestamps.length - 1) / spanMs) * 1000) : null;

  return { spanMs, approximateSamplingHz };
}

function frameCoverageScore(frameCount: number, spanMs: number): number {
  if (frameCount < MIN_FRAMES_REQUIRED) return 20;
  if (spanMs < 100) return 40;
  if (frameCount >= 20 && spanMs >= 300) return 100;
  if (frameCount >= 10 && spanMs >= 200) return 90;
  if (frameCount >= MIN_FRAMES_REQUIRED && spanMs >= 120) return 75;
  return 60;
}

function cameraObservabilityScore(policy: CameraPolicy | null): number {
  if (!policy) return 35;
  if (policy.support === "preferred") return 100;
  if (policy.support === "fallback") return 84;
  return 58;
}

/**
 * Capture-level evidence gate that runs before movement scoring.
 *
 * The metric extractor answers "what did the geometry look like?"
 * This gate answers the prior question "was the capture good enough to justify
 * athlete-facing scoring from this view?"
 */
export function assessJointMapCapture(
  input: JointMapCaptureInput
): JointMapCaptureAssessment {
  const policy = getCameraPolicy(input.movementId, input.cameraAngle);
  const frameCount = input.frames.length;
  const visibility = meanLandmarkVisibility(input);
  const { spanMs, approximateSamplingHz } = temporalStats(input);
  const coverageScore = frameCoverageScore(frameCount, spanMs);
  const cameraScore = cameraObservabilityScore(policy);

  const observabilityScore = clamp(
    cameraScore * 0.4 + visibility * 0.35 + coverageScore * 0.25
  );

  const reasons: string[] = [];
  const cameraSupport = policy?.support ?? "unsupported";
  const scoringSupport = policy?.scoringSupport ?? "limited";

  if (!input.cameraAngle) {
    reasons.push("Camera angle is missing, so movement-specific observability cannot be verified.");
  } else if (!policy) {
    reasons.push(
      `${input.cameraAngle} is not a registered scoring view for ${input.movementId}.`
    );
  } else if (policy.support === "low-confidence") {
    reasons.push("Camera view is registered as low-confidence for this movement.");
  } else if (policy.support === "fallback") {
    reasons.push("Camera view is a fallback rather than the preferred scoring view.");
  }

  if (frameCount < MIN_FRAMES_REQUIRED) {
    reasons.push(
      `Only ${frameCount} pose frames were available; at least ${MIN_FRAMES_REQUIRED} are required.`
    );
  } else if (spanMs < 120) {
    reasons.push("Temporal coverage is too short to support reliable movement sequencing.");
  } else if (frameCount < 10) {
    reasons.push("Frame coverage is adequate for geometry but limited for temporal sequencing.");
  }

  if (visibility < 45) {
    reasons.push("Mean landmark visibility is too low for reliable joint-chain interpretation.");
  } else if (visibility < 70) {
    reasons.push("Landmark visibility is usable but weak enough to limit confidence.");
  }

  let decision: JointMapCaptureAssessment["decision"] = "score";
  let confidenceCap = 95;

  if (
    frameCount < MIN_FRAMES_REQUIRED ||
    visibility < 45 ||
    !policy
  ) {
    decision = "recapture";
    confidenceCap = 29;
  } else if (
    spanMs < 120 ||
    policy.support === "low-confidence" ||
    policy.scoringSupport === "limited" ||
    observabilityScore < 70
  ) {
    decision = "review";
    confidenceCap = 54;
  } else if (policy.support === "fallback" || visibility < 70 || observabilityScore < 85) {
    decision = "review";
    confidenceCap = 79;
  }

  if (reasons.length === 0) {
    reasons.push("Preferred view with adequate temporal coverage and strong landmark visibility.");
  }

  return {
    movementId: input.movementId,
    cameraAngle: input.cameraAngle ?? null,
    observabilityScore,
    confidenceCap,
    decision,
    frameCount,
    temporalSpanMs: spanMs,
    approximateSamplingHz,
    meanLandmarkVisibility: visibility,
    cameraSupport,
    scoringSupport,
    reasons,
  };
}

/**
 * Cost-aware precision selector. Returns the cheapest tier that directly
 * supports every requested measurement capability.
 */
export function selectCheapestMeasurementTier(
  request: MeasurementTierRequest
): MeasurementTier {
  const ordered = [...MEASUREMENT_TIERS].sort((a, b) => a.rank - b.rank);

  return (
    ordered.find((tier) =>
      request.capabilities.every((capability) =>
        tier.capabilities.includes(capability)
      )
    ) ?? ordered[ordered.length - 1]!
  );
}
