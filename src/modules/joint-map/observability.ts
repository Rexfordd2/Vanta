import {
  BASIC_JUMP_TAKEOFF_CAMERA_ANGLES,
  FIRST_STEP_ACCELERATION_CAMERA_ANGLES,
  LANDING_MECHANICS_CAMERA_ANGLES,
  SPRINT_MECHANICS_CAMERA_ANGLES,
} from "@/modules/movements";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import { MEASUREMENT_TIERS } from "./principles";
import { getJointMapMovementContract } from "./movement-contracts";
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

export function getJointMapCameraPolicy(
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

function requiredLandmarkVisibility(input: JointMapCaptureInput): number {
  const contract = getJointMapMovementContract(input.movementId);
  if (input.frames.length === 0 || contract.requiredLandmarks.length === 0) return 0;

  let visibilityTotal = 0;
  let expectedPoints = 0;

  for (const frame of input.frames) {
    for (const landmarkName of contract.requiredLandmarks) {
      expectedPoints += 1;
      const point = frame.landmarks[landmarkName];
      visibilityTotal += point?.visibility ?? 0;
    }
  }

  return expectedPoints > 0
    ? clamp((visibilityTotal / expectedPoints) * 100)
    : 0;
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

function frameCoverageScore(
  frameCount: number,
  spanMs: number,
  minimumFrames: number,
  minimumTemporalSpanMs: number
): number {
  if (frameCount < minimumFrames) return 20;
  if (spanMs < minimumTemporalSpanMs * 0.75) return 40;
  if (frameCount >= 20 && spanMs >= Math.max(300, minimumTemporalSpanMs * 2)) return 100;
  if (frameCount >= 10 && spanMs >= Math.max(200, minimumTemporalSpanMs * 1.5)) return 90;
  if (frameCount >= minimumFrames && spanMs >= minimumTemporalSpanMs) return 75;
  return 60;
}

function cameraObservabilityScore(policy: CameraPolicy | null): number {
  if (!policy) return 35;
  if (policy.support === "preferred") return 100;
  if (policy.support === "fallback") return 84;
  return 58;
}

export function jointMapViewConfidenceMultiplier(
  movementId: MovementId,
  cameraAngle?: AnalysisCameraAngle
): number {
  const policy = getJointMapCameraPolicy(movementId, cameraAngle);
  if (!policy) return 0.6;
  if (policy.support === "preferred") return 1;
  if (policy.support === "fallback") return 0.88;
  return 0.7;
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
  const policy = getJointMapCameraPolicy(input.movementId, input.cameraAngle);
  const contract = getJointMapMovementContract(input.movementId);
  const frameCount = input.frames.length;
  const visibility = meanLandmarkVisibility(input);
  const requiredVisibility = requiredLandmarkVisibility(input);
  const { spanMs, approximateSamplingHz } = temporalStats(input);
  const coverageScore = frameCoverageScore(
    frameCount,
    spanMs,
    contract.minimumFrames,
    contract.minimumTemporalSpanMs
  );
  const cameraScore = cameraObservabilityScore(policy);

  const observabilityScore = clamp(
    cameraScore * 0.35 +
      requiredVisibility * 0.3 +
      visibility * 0.15 +
      coverageScore * 0.2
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

  if (frameCount < contract.minimumFrames) {
    reasons.push(
      `Only ${frameCount} pose frames were available; at least ${contract.minimumFrames} are required.`
    );
  } else if (spanMs < contract.minimumTemporalSpanMs) {
    reasons.push("Temporal coverage is too short to support reliable movement sequencing.");
  } else if (frameCount < 10) {
    reasons.push("Frame coverage is adequate for geometry but limited for temporal sequencing.");
  }

  if (requiredVisibility < 45) {
    reasons.push(
      "Movement-required landmarks are not visible enough for reliable joint-chain interpretation."
    );
  } else if (requiredVisibility < 70) {
    reasons.push(
      "Movement-required landmark visibility is usable but weak enough to limit confidence."
    );
  }

  if (visibility < 45) {
    reasons.push("Overall landmark visibility is too low for reliable interpretation.");
  } else if (visibility < 70) {
    reasons.push("Overall landmark visibility is usable but weak enough to limit confidence.");
  }

  let decision: JointMapCaptureAssessment["decision"] = "score";
  let confidenceCap = 95;

  if (
    frameCount < contract.minimumFrames ||
    requiredVisibility < 45 ||
    visibility < 45 ||
    !policy
  ) {
    decision = "recapture";
    confidenceCap = 29;
  } else if (
    spanMs < contract.minimumTemporalSpanMs ||
    policy.support === "low-confidence" ||
    policy.scoringSupport === "limited" ||
    observabilityScore < 70
  ) {
    decision = "review";
    confidenceCap = 54;
  } else if (
    policy.support === "fallback" ||
    requiredVisibility < 70 ||
    visibility < 70 ||
    observabilityScore < 85
  ) {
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
    requiredLandmarkVisibility: requiredVisibility,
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
