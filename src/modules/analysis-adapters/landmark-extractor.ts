/**
 * Landmark Extractor — production rule-based metric extraction from pose frames.
 *
 * Operates on LandmarkFrame arrays (MediaPipe Pose-compatible format).
 * All metric scores are computed deterministically from 2D geometry.
 * Per-metric confidence is derived from landmark visibility.
 *
 * Supported movements: all four Phase 1 movements.
 */

import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import type { LandmarkFrame, LandmarkExtractionResult, LandmarkPoint, MetricObservation } from "./types";
import { segmentMovementPhases } from "@/modules/joint-map/phase-segmentation";
import { buildJointMapEvidenceGraph } from "@/modules/joint-map/evidence-graph";
import { deriveJointMapTemporalFeatures } from "@/modules/joint-map/temporal-features";

// Minimum frames required before extraction is attempted.
export const MIN_FRAMES_REQUIRED = 5;

// If the computed adapter-level confidence falls below this threshold,
// the production adapter routes to manual review without publishing scores.
export const CONFIDENCE_ABORT_THRESHOLD = 30;

// ─── Geometry Utilities ──────────────────────────────────────────────────────

/** Angle in degrees at vertex B formed by vectors BA and BC. */
function jointAngle(a: LandmarkPoint, b: LandmarkPoint, c: LandmarkPoint): number {
  const ba = { x: a.x - b.x, y: a.y - b.y };
  const bc = { x: c.x - b.x, y: c.y - b.y };
  const dot = ba.x * bc.x + ba.y * bc.y;
  const mag = Math.sqrt((ba.x ** 2 + ba.y ** 2) * (bc.x ** 2 + bc.y ** 2));
  if (mag === 0) return 180;
  return Math.acos(Math.max(-1, Math.min(1, dot / mag))) * (180 / Math.PI);
}

/**
 * Angle in degrees from the upward vertical for the segment from `from` to `to`.
 * Positive = leaning/pointing forward (right, in a right-facing image).
 * In image coords y increases downward, so we invert y when projecting onto vertical.
 */
function segmentAngleFromVertical(from: LandmarkPoint, to: LandmarkPoint): number {
  const dx = to.x - from.x;
  const dy = from.y - to.y; // inverted: positive dy = going up in image
  return Math.atan2(dx, dy) * (180 / Math.PI);
}

/** Midpoint between two landmarks. Visibility is averaged. */
function midpoint(a: LandmarkPoint, b: LandmarkPoint): LandmarkPoint {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: a.z !== undefined && b.z !== undefined ? (a.z + b.z) / 2 : undefined,
    visibility:
      a.visibility !== undefined && b.visibility !== undefined
        ? (a.visibility + b.visibility) / 2
        : undefined,
  };
}

/** Euclidean distance between two landmarks. */
function distance(a: LandmarkPoint, b: LandmarkPoint): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

/**
 * Returns a confidence score [0, 100] based on the visibility of the supplied
 * landmarks. Missing landmarks (undefined) count as zero visibility.
 */
function landmarkConfidence(points: Array<LandmarkPoint | undefined>): number {
  if (points.length === 0) return 0;
  const present = points.filter((p): p is LandmarkPoint => p !== undefined);
  if (present.length === 0) return 0;
  const coverageRatio = present.length / points.length;
  const avgVisibility =
    present.reduce((sum, p) => sum + (p.visibility ?? 0.5), 0) / present.length;
  return Math.round(avgVisibility * coverageRatio * 100);
}

/**
 * Clamps a numeric score to [0, 100] and rounds to an integer.
 */
function clamp(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Linear decay score: 100 at ideal angle, decays to 0 at maxDeviation from ideal.
 */
function angleScore(actual: number, ideal: number, maxDeviation: number): number {
  return clamp(100 - (Math.abs(actual - ideal) / maxDeviation) * 100);
}

/**
 * Returns the median value from an array of numbers.
 */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * Retrieves a named landmark from a frame. Returns undefined if absent.
 */
function lm(frame: LandmarkFrame, name: string): LandmarkPoint | undefined {
  return frame.landmarks[name];
}

// ─── Camera-Angle Confidence Multipliers ─────────────────────────────────────

const CAMERA_CONFIDENCE_MULTIPLIER: Partial<Record<AnalysisCameraAngle, number>> = {
  side: 1.0,
  rear_45: 0.88,
  front_45: 0.88,
  front: 0.65,
  rear: 0.70,
};

function cameraConfidenceMultiplier(angle?: AnalysisCameraAngle): number {
  return angle ? (CAMERA_CONFIDENCE_MULTIPLIER[angle] ?? 0.80) : 0.80;
}

// ─── Per-Movement Extractors ─────────────────────────────────────────────────

/**
 * First-Step Acceleration
 *
 * Preferred angle: side. Works for rear_45. Low-confidence at front.
 *
 * Metric IDs:
 *   projectionAngle, frontShinAngle, rearLegTripleExtension,
 *   firstStepPlacement, armActionTiming, headTorsoPelvisAlignment,
 *   wastedMotionPenalty, launchEfficiency
 */
function extractFirstStepAcceleration(
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): LandmarkExtractionResult {
  const notes: string[] = [];

  if (cameraAngle === "front") {
    notes.push(
      "Front angle detected. Projection angle and launch displacement are low-confidence from this view."
    );
  }

  const camMul = cameraConfidenceMultiplier(cameraAngle);

  // ── projectionAngle ───────────────────────────────────────────────────────
  // Trunk lean at launch: angle of shoulder_mid → hip_mid from vertical.
  // Ideal: ~42° forward lean (horizontal projection).
  const projAngles = frames.flatMap((frame) => {
    const lShoulder = lm(frame, "left_shoulder");
    const rShoulder = lm(frame, "right_shoulder");
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    if (!lShoulder || !rShoulder || !lHip || !rHip) return [];
    const sMid = midpoint(lShoulder, rShoulder);
    const hMid = midpoint(lHip, rHip);
    return [segmentAngleFromVertical(hMid, sMid)];
  });
  const projAngleVal = median(projAngles);
  const projAngConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_shoulder"),
        lm(f, "right_shoulder"),
        lm(f, "left_hip"),
        lm(f, "right_hip"),
      ])
    ) * camMul
  );
  // Front angle: projection is less reliable — add penalty
  const projAngConfFinal =
    cameraAngle === "front" ? clamp(projAngConf - 25) : projAngConf;
  const projectionAngle: MetricObservation = {
    metricId: "projectionAngle",
    score: angleScore(projAngleVal, 42, 45),
    confidenceScore: projAngConfFinal,
    rawValue: Math.round(projAngleVal * 10) / 10,
  };

  // ── frontShinAngle ────────────────────────────────────────────────────────
  // Front shin direction relative to vertical. Ideal: 20-30° forward from vertical.
  // Front leg = the ankle with greater x-value (athlete facing right).
  const frontShinAngles = frames.flatMap((frame) => {
    const lKnee = lm(frame, "left_knee");
    const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle");
    const rAnkle = lm(frame, "right_ankle");
    if (!lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    // Front leg = the one whose ankle is further forward (higher x in right-facing view)
    const useFront = rAnkle.x >= lAnkle.x
      ? { knee: rKnee, ankle: rAnkle }
      : { knee: lKnee, ankle: lAnkle };
    return [segmentAngleFromVertical(useFront.knee, useFront.ankle)];
  });
  const frontShinVal = median(frontShinAngles);
  const frontShinConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_knee"),
        lm(f, "right_knee"),
        lm(f, "left_ankle"),
        lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const frontShinAngle: MetricObservation = {
    metricId: "frontShinAngle",
    score: angleScore(frontShinVal, 25, 35),
    confidenceScore: frontShinConf,
    rawValue: Math.round(frontShinVal * 10) / 10,
  };

  // ── rearLegTripleExtension ────────────────────────────────────────────────
  // Peak extension of rear leg (hip-knee-ankle angle). Ideal: >165° at peak.
  const rearExtAngles = frames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee");
    const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle");
    const rAnkle = lm(frame, "right_ankle");
    if (!lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    // Rear leg = the one whose ankle has the lower x-value
    const useRear =
      lAnkle.x <= rAnkle.x
        ? { hip: lHip, knee: lKnee, ankle: lAnkle }
        : { hip: rHip, knee: rKnee, ankle: rAnkle };
    return [jointAngle(useRear.hip, useRear.knee, useRear.ankle)];
  });
  const peakExtension = Math.max(...rearExtAngles, 100);
  const rearExtConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_hip"),
        lm(f, "right_hip"),
        lm(f, "left_knee"),
        lm(f, "right_knee"),
        lm(f, "left_ankle"),
        lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const rearLegTripleExtension: MetricObservation = {
    metricId: "rearLegTripleExtension",
    score: clamp(((peakExtension - 100) / 80) * 100),
    confidenceScore: rearExtConf,
    rawValue: Math.round(peakExtension * 10) / 10,
  };

  // ── firstStepPlacement ────────────────────────────────────────────────────
  // Horizontal distance from front ankle to front hip at contact.
  // Ideal: foot under hip (near zero horizontal offset).
  const stepOffsets = frames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    const lAnkle = lm(frame, "left_ankle");
    const rAnkle = lm(frame, "right_ankle");
    if (!lHip || !rHip || !lAnkle || !rAnkle) return [];
    const frontAnkle = rAnkle.x >= lAnkle.x ? rAnkle : lAnkle;
    const frontHip = rAnkle.x >= lAnkle.x ? rHip : lHip;
    // Normalized offset: positive = foot ahead of hip (overreaching)
    return [frontAnkle.x - frontHip.x];
  });
  const stepOffset = median(stepOffsets);
  const stepConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_hip"),
        lm(f, "right_hip"),
        lm(f, "left_ankle"),
        lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  // Penalty: each 0.05 of normalized forward overreach costs 15 points
  const firstStepPlacement: MetricObservation = {
    metricId: "firstStepPlacement",
    score: clamp(100 - Math.max(0, stepOffset) * 300),
    confidenceScore: stepConf,
    rawValue: Math.round(stepOffset * 1000) / 1000,
  };

  // ── armActionTiming ───────────────────────────────────────────────────────
  // Elbow flexion angle during drive phase. Ideal: ~85° at elbow.
  const elbowAngles = frames.flatMap((frame) => {
    const lShoulder = lm(frame, "left_shoulder");
    const rShoulder = lm(frame, "right_shoulder");
    const lElbow = lm(frame, "left_elbow");
    const rElbow = lm(frame, "right_elbow");
    const lWrist = lm(frame, "left_wrist");
    const rWrist = lm(frame, "right_wrist");
    if (!lShoulder || !rShoulder || !lElbow || !rElbow || !lWrist || !rWrist) return [];
    const lAngle = jointAngle(lShoulder, lElbow, lWrist);
    const rAngle = jointAngle(rShoulder, rElbow, rWrist);
    return [(lAngle + rAngle) / 2];
  });
  const medianElbow = median(elbowAngles);
  const armConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_elbow"),
        lm(f, "right_elbow"),
        lm(f, "left_wrist"),
        lm(f, "right_wrist"),
      ])
    ) * camMul
  );
  const armActionTiming: MetricObservation = {
    metricId: "armActionTiming",
    score: angleScore(medianElbow, 85, 45),
    confidenceScore: armConf,
    rawValue: Math.round(medianElbow * 10) / 10,
  };

  // ── headTorsoPelvisAlignment ──────────────────────────────────────────────
  // Collinearity of nose → shoulder_mid → hip_mid.
  // Measured as perpendicular deviation of shoulder_mid from the nose-to-hip line.
  const alignmentScores = frames.flatMap((frame) => {
    const nose = lm(frame, "nose");
    const lShoulder = lm(frame, "left_shoulder");
    const rShoulder = lm(frame, "right_shoulder");
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    if (!nose || !lShoulder || !rShoulder || !lHip || !rHip) return [];
    const sMid = midpoint(lShoulder, rShoulder);
    const hMid = midpoint(lHip, rHip);
    // Perpendicular distance of sMid from the line nose → hMid
    const lineLen = distance(nose, hMid);
    if (lineLen === 0) return [100];
    const area = Math.abs(
      (hMid.x - nose.x) * (nose.y - sMid.y) - (nose.x - sMid.x) * (hMid.y - nose.y)
    );
    const perpDist = area / lineLen;
    // Normalize: deviation of 0.05 frame-units = significant misalignment
    return [clamp(100 - (perpDist / 0.05) * 60)];
  });
  const alignmentVal = median(alignmentScores);
  const alignConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "nose"),
        lm(f, "left_shoulder"),
        lm(f, "right_shoulder"),
        lm(f, "left_hip"),
        lm(f, "right_hip"),
      ])
    ) * camMul
  );
  const headTorsoPelvisAlignment: MetricObservation = {
    metricId: "headTorsoPelvisAlignment",
    score: alignmentVal,
    confidenceScore: alignConf,
    rawValue: null,
  };

  // ── wastedMotionPenalty ───────────────────────────────────────────────────
  // Standard deviation of hip_mid y-position across frames.
  // Low lateral/vertical variance = clean first move.
  const hipYPositions = frames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    if (!lHip || !rHip) return [];
    return [(lHip.y + rHip.y) / 2];
  });
  let wastedMotionScore = 80;
  if (hipYPositions.length >= 2) {
    const mean = hipYPositions.reduce((s, v) => s + v, 0) / hipYPositions.length;
    const variance =
      hipYPositions.reduce((s, v) => s + (v - mean) ** 2, 0) / hipYPositions.length;
    const stdDev = Math.sqrt(variance);
    // stdDev of 0.02 normalized units = acceptable; each +0.01 costs 20 points
    wastedMotionScore = clamp(100 - (stdDev / 0.02) * 20);
  }
  const wastedConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [lm(f, "left_hip"), lm(f, "right_hip")])
    ) * camMul
  );
  const wastedMotionPenalty: MetricObservation = {
    metricId: "wastedMotionPenalty",
    score: wastedMotionScore,
    confidenceScore: wastedConf,
    rawValue: null,
  };

  // ── launchEfficiency ──────────────────────────────────────────────────────
  // Forward (x-axis) displacement of hip_mid from first to last frame,
  // normalized by body height proxy (shoulder-to-hip distance).
  let launchScore = 60;
  let launchRaw: number | null = null;
  if (frames.length >= 2) {
    const firstFrame = frames[0];
    const lastFrame = frames[frames.length - 1];
    const fLHip = lm(firstFrame, "left_hip");
    const fRHip = lm(firstFrame, "right_hip");
    const lLHip = lm(lastFrame, "left_hip");
    const lRHip = lm(lastFrame, "right_hip");
    const fLShoulder = lm(firstFrame, "left_shoulder");
    const fRShoulder = lm(firstFrame, "right_shoulder");
    if (fLHip && fRHip && lLHip && lRHip) {
      const startX = (fLHip.x + fRHip.x) / 2;
      const endX = (lLHip.x + lRHip.x) / 2;
      const displacement = endX - startX;
      // Normalize: expected 0.3 normalized units = full score
      const heightProxy =
        fLShoulder && fRShoulder
          ? distance(midpoint(fLShoulder, fRShoulder), midpoint(fLHip, fRHip))
          : 0.2;
      const normalizedDisp = heightProxy > 0 ? displacement / heightProxy : displacement;
      launchScore = clamp((normalizedDisp / 1.5) * 100);
      launchRaw = Math.round(normalizedDisp * 100) / 100;
    }
  }
  const launchConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [lm(f, "left_hip"), lm(f, "right_hip")])
    ) * camMul * (cameraAngle === "front" ? 0.6 : 1.0)
  );
  const launchEfficiency: MetricObservation = {
    metricId: "launchEfficiency",
    score: launchScore,
    confidenceScore: launchConf,
    rawValue: launchRaw,
  };

  const allObservations = [
    projectionAngle,
    frontShinAngle,
    rearLegTripleExtension,
    firstStepPlacement,
    armActionTiming,
    headTorsoPelvisAlignment,
    wastedMotionPenalty,
    launchEfficiency,
  ];

  const overallConfidence = clamp(
    (allObservations.reduce((sum, m) => sum + (m.confidenceScore ?? 0), 0) /
      allObservations.length) *
      camMul
  );

  return { metricObservations: allObservations, overallConfidence, notes };
}

/**
 * Sprint Mechanics
 *
 * Preferred angle: side. Works for rear_45. Low-confidence at front.
 *
 * Metric IDs:
 *   postureAndProjection, shinAnglesAndStrikePattern, frontsideMechanics,
 *   backsideRecoveryEfficiency, armActionRhythm, pelvisTrunkStability,
 *   strideTimingRhythm, contactEfficiencyProxy
 */
function extractSprintMechanics(
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): LandmarkExtractionResult {
  const notes: string[] = [];

  if (cameraAngle === "front") {
    notes.push(
      "Front angle detected. Strike location and force direction scoring carry lower confidence."
    );
  }

  const camMul = cameraConfidenceMultiplier(cameraAngle);

  // ── postureAndProjection ──────────────────────────────────────────────────
  // Trunk angle from vertical across sprint frames. Ideal: slight forward lean ~10-15°.
  const trunkAngles = frames.flatMap((frame) => {
    const lS = lm(frame, "left_shoulder");
    const rS = lm(frame, "right_shoulder");
    const lH = lm(frame, "left_hip");
    const rH = lm(frame, "right_hip");
    if (!lS || !rS || !lH || !rH) return [];
    return [segmentAngleFromVertical(midpoint(lH, rH), midpoint(lS, rS))];
  });
  const trunkMedian = median(trunkAngles);
  const postureConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_shoulder"),
        lm(f, "right_shoulder"),
        lm(f, "left_hip"),
        lm(f, "right_hip"),
      ])
    ) * camMul
  );
  const postureAndProjection: MetricObservation = {
    metricId: "postureAndProjection",
    score: angleScore(trunkMedian, 12, 30),
    confidenceScore: postureConf,
    rawValue: Math.round(trunkMedian * 10) / 10,
  };

  // ── shinAnglesAndStrikePattern ─────────────────────────────────────────────
  // Stance shin angle at each foot contact frame. Ideal: ~15° backward lean from vertical
  // (foot under or behind CoM).
  const shinAngles = frames.flatMap((frame) => {
    const lKnee = lm(frame, "left_knee");
    const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle");
    const rAnkle = lm(frame, "right_ankle");
    if (!lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    const l = segmentAngleFromVertical(lKnee, lAnkle);
    const r = segmentAngleFromVertical(rKnee, rAnkle);
    return [(l + r) / 2];
  });
  const shinMedian = median(shinAngles);
  // Ideal: slightly negative (backward lean = foot under body)
  const shinConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_knee"),
        lm(f, "right_knee"),
        lm(f, "left_ankle"),
        lm(f, "right_ankle"),
      ])
    ) * camMul * (cameraAngle === "front" ? 0.7 : 1.0)
  );
  const shinAnglesAndStrikePattern: MetricObservation = {
    metricId: "shinAnglesAndStrikePattern",
    score: angleScore(shinMedian, -8, 25),
    confidenceScore: shinConf,
    rawValue: Math.round(shinMedian * 10) / 10,
  };

  // ── frontsideMechanics ────────────────────────────────────────────────────
  // Quality of knee lift: maximum thigh angle (hip-knee relative to vertical).
  // Ideal: >60° thigh lift at peak.
  const thighLifts = frames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee");
    const rKnee = lm(frame, "right_knee");
    if (!lHip || !rHip || !lKnee || !rKnee) return [];
    const lLift = Math.abs(segmentAngleFromVertical(lHip, lKnee));
    const rLift = Math.abs(segmentAngleFromVertical(rHip, rKnee));
    return [Math.max(lLift, rLift)];
  });
  const peakThighLift = Math.max(...thighLifts, 0);
  const frontsideConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_hip"),
        lm(f, "right_hip"),
        lm(f, "left_knee"),
        lm(f, "right_knee"),
      ])
    ) * camMul
  );
  const frontsideMechanics: MetricObservation = {
    metricId: "frontsideMechanics",
    score: clamp((peakThighLift / 65) * 100),
    confidenceScore: frontsideConf,
    rawValue: Math.round(peakThighLift * 10) / 10,
  };

  // ── backsideRecoveryEfficiency ─────────────────────────────────────────────
  // Minimum thigh angle behind body (lower = less backside cycling).
  // Ideal: never more than -30° behind vertical.
  const backAngles = frames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee");
    const rKnee = lm(frame, "right_knee");
    if (!lHip || !rHip || !lKnee || !rKnee) return [];
    const l = segmentAngleFromVertical(lHip, lKnee);
    const r = segmentAngleFromVertical(rHip, rKnee);
    return [Math.min(l, r)];
  });
  const minBackAngle = Math.min(...backAngles, 0);
  const backsideConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_hip"),
        lm(f, "right_hip"),
        lm(f, "left_knee"),
        lm(f, "right_knee"),
      ])
    ) * camMul
  );
  // Score: -30° is ideal (tight recovery), -60° = 0 score (excessive backside)
  const backsideRecoveryEfficiency: MetricObservation = {
    metricId: "backsideRecoveryEfficiency",
    score: clamp(100 - (Math.abs(minBackAngle + 30) / 30) * 100),
    confidenceScore: backsideConf,
    rawValue: Math.round(minBackAngle * 10) / 10,
  };

  // ── armActionRhythm ───────────────────────────────────────────────────────
  // Arm symmetry and elbow angle consistency. Ideal elbow: ~85°.
  const armSymmetry = frames.flatMap((frame) => {
    const lS = lm(frame, "left_shoulder");
    const rS = lm(frame, "right_shoulder");
    const lE = lm(frame, "left_elbow");
    const rE = lm(frame, "right_elbow");
    const lW = lm(frame, "left_wrist");
    const rW = lm(frame, "right_wrist");
    if (!lS || !rS || !lE || !rE || !lW || !rW) return [];
    const lA = jointAngle(lS, lE, lW);
    const rA = jointAngle(rS, rE, rW);
    const symmetryScore = 100 - Math.abs(lA - rA) * 1.5;
    const rangeScore = angleScore((lA + rA) / 2, 85, 50);
    return [(symmetryScore + rangeScore) / 2];
  });
  const armRhythmScore = median(armSymmetry);
  const armRhythmConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_elbow"),
        lm(f, "right_elbow"),
        lm(f, "left_wrist"),
        lm(f, "right_wrist"),
      ])
    ) * camMul
  );
  const armActionRhythm: MetricObservation = {
    metricId: "armActionRhythm",
    score: clamp(armRhythmScore),
    confidenceScore: armRhythmConf,
    rawValue: null,
  };

  // ── pelvisTrunkStability ───────────────────────────────────────────────────
  // Lateral stability: variance of hip midpoint x-position (lateral sway).
  const hipXValues = frames.flatMap((frame) => {
    const lH = lm(frame, "left_hip");
    const rH = lm(frame, "right_hip");
    if (!lH || !rH) return [];
    return [(lH.x + rH.x) / 2];
  });
  let pelvisScore = 75;
  if (hipXValues.length >= 3) {
    const mean = hipXValues.reduce((s, v) => s + v, 0) / hipXValues.length;
    const variance =
      hipXValues.reduce((s, v) => s + (v - mean) ** 2, 0) / hipXValues.length;
    const stdDev = Math.sqrt(variance);
    pelvisScore = clamp(100 - (stdDev / 0.015) * 30);
  }
  const pelvisConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [lm(f, "left_hip"), lm(f, "right_hip")])
    ) * camMul
  );
  const pelvisTrunkStability: MetricObservation = {
    metricId: "pelvisTrunkStability",
    score: pelvisScore,
    confidenceScore: pelvisConf,
    rawValue: null,
  };

  // ── strideTimingRhythm ─────────────────────────────────────────────────────
  // Timing consistency: variance in ankle y-position cadence (proxy for stride rhythm).
  const ankleYValues = frames.flatMap((frame) => {
    const lA = lm(frame, "left_ankle");
    const rA = lm(frame, "right_ankle");
    if (!lA || !rA) return [];
    return [Math.min(lA.y, rA.y)];
  });
  let strideScore = 70;
  if (ankleYValues.length >= 4) {
    const mean = ankleYValues.reduce((s, v) => s + v, 0) / ankleYValues.length;
    const variance =
      ankleYValues.reduce((s, v) => s + (v - mean) ** 2, 0) / ankleYValues.length;
    const stdDev = Math.sqrt(variance);
    strideScore = clamp(100 - (stdDev / 0.03) * 20);
  }
  const strideConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [lm(f, "left_ankle"), lm(f, "right_ankle")])
    ) * camMul
  );
  const strideTimingRhythm: MetricObservation = {
    metricId: "strideTimingRhythm",
    score: strideScore,
    confidenceScore: strideConf,
    rawValue: null,
  };

  // ── contactEfficiencyProxy ─────────────────────────────────────────────────
  // Proxy: horizontal vs. vertical foot displacement ratio. More horizontal = better.
  let contactScore = 65;
  if (frames.length >= 2) {
    const xDisps = frames.slice(1).flatMap((frame, i) => {
      const prev = frames[i];
      const pA = lm(prev, "left_ankle") ?? lm(prev, "right_ankle");
      const cA = lm(frame, "left_ankle") ?? lm(frame, "right_ankle");
      if (!pA || !cA) return [];
      const dx = Math.abs(cA.x - pA.x);
      const dy = Math.abs(cA.y - pA.y);
      return [dy === 0 ? 1 : dx / (dx + dy)];
    });
    if (xDisps.length > 0) {
      const meanRatio = xDisps.reduce((s, v) => s + v, 0) / xDisps.length;
      contactScore = clamp(meanRatio * 120);
    }
  }
  const contactConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [lm(f, "left_ankle"), lm(f, "right_ankle")])
    ) * camMul * (cameraAngle === "front" ? 0.65 : 1.0)
  );
  const contactEfficiencyProxy: MetricObservation = {
    metricId: "contactEfficiencyProxy",
    score: contactScore,
    confidenceScore: contactConf,
    rawValue: null,
  };

  const allObservations = [
    postureAndProjection,
    shinAnglesAndStrikePattern,
    frontsideMechanics,
    backsideRecoveryEfficiency,
    armActionRhythm,
    pelvisTrunkStability,
    strideTimingRhythm,
    contactEfficiencyProxy,
  ];

  const overallConfidence = clamp(
    (allObservations.reduce((sum, m) => sum + (m.confidenceScore ?? 0), 0) /
      allObservations.length) *
      camMul
  );

  return { metricObservations: allObservations, overallConfidence, notes };
}

/**
 * Basic Jump Takeoff
 *
 * Preferred angle: side. Front view usable for symmetry only.
 *
 * Metric IDs:
 *   loadingPosition, armSwingTiming, hipKneeAnkleSequencing, forceDirection,
 *   trunkPosition, symmetryBalance, takeoffCoordination, landingPreparation
 */
function extractBasicJumpTakeoff(
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): LandmarkExtractionResult {
  const notes: string[] = [];

  if (cameraAngle === "front") {
    notes.push(
      "Front angle detected. Sequencing and force direction carry lower confidence; symmetry scoring is most reliable."
    );
  }

  const camMul = cameraConfidenceMultiplier(cameraAngle);
  const isFront = cameraAngle === "front";

  // ── loadingPosition ────────────────────────────────────────────────────────
  // Minimum knee angle during the loading (eccentric) phase.
  // Ideal: 80-100° (good depth without excessive squat).
  const kneeAngles = frames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip");
    const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee");
    const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle");
    const rAnkle = lm(frame, "right_ankle");
    if (!lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    return [(jointAngle(lHip, lKnee, lAnkle) + jointAngle(rHip, rKnee, rAnkle)) / 2];
  });
  const minKneeAngle = Math.min(...kneeAngles, 180);
  const loadConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_hip"), lm(f, "right_hip"),
        lm(f, "left_knee"), lm(f, "right_knee"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const loadingPosition: MetricObservation = {
    metricId: "loadingPosition",
    score: angleScore(minKneeAngle, 90, 40),
    confidenceScore: loadConf,
    rawValue: Math.round(minKneeAngle * 10) / 10,
  };

  // ── armSwingTiming ─────────────────────────────────────────────────────────
  // Wrist height range as a proxy for arm swing amplitude.
  // Ideal: wrists travel from below hip to above shoulder.
  const wristHeightRanges = (() => {
    const lWrists = frames.flatMap((f) => { const p = lm(f, "left_wrist"); return p ? [p.y] : []; });
    const rWrists = frames.flatMap((f) => { const p = lm(f, "right_wrist"); return p ? [p.y] : []; });
    if (lWrists.length === 0 && rWrists.length === 0) return 0;
    const all = [...lWrists, ...rWrists];
    return Math.max(...all) - Math.min(...all);
  })();
  const armSwingConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [lm(f, "left_wrist"), lm(f, "right_wrist")])
    ) * camMul
  );
  // Range of 0.3 normalized units = full score
  const armSwingTiming: MetricObservation = {
    metricId: "armSwingTiming",
    score: clamp((wristHeightRanges / 0.3) * 100),
    confidenceScore: armSwingConf,
    rawValue: Math.round(wristHeightRanges * 100) / 100,
  };

  // ── hipKneeAnkleSequencing ────────────────────────────────────────────────
  // Checks that hips, knees, and ankles extend in the correct sequence.
  // Proxy: the rate at which knee angle increases (extension) matches hip extension.
  const seqScores = frames.slice(1).flatMap((frame, i) => {
    const prev = frames[i];
    const pLHip = lm(prev, "left_hip"); const pRHip = lm(prev, "right_hip");
    const pLKnee = lm(prev, "left_knee"); const pRKnee = lm(prev, "right_knee");
    const pLAnkle = lm(prev, "left_ankle"); const pRAnkle = lm(prev, "right_ankle");
    const cLHip = lm(frame, "left_hip"); const cRHip = lm(frame, "right_hip");
    const cLKnee = lm(frame, "left_knee"); const cRKnee = lm(frame, "right_knee");
    const cLAnkle = lm(frame, "left_ankle"); const cRAnkle = lm(frame, "right_ankle");
    if (!pLHip || !pRHip || !pLKnee || !pRKnee || !pLAnkle || !pRAnkle) return [];
    if (!cLHip || !cRHip || !cLKnee || !cRKnee || !cLAnkle || !cRAnkle) return [];
    const prevKnee = (jointAngle(pLHip, pLKnee, pLAnkle) + jointAngle(pRHip, pRKnee, pRAnkle)) / 2;
    const currKnee = (jointAngle(cLHip, cLKnee, cLAnkle) + jointAngle(cRHip, cRKnee, cRAnkle)) / 2;
    // Positive delta = extending = good during takeoff
    return [currKnee > prevKnee ? 100 : 40];
  });
  const seqScore = median(seqScores.length > 0 ? seqScores : [65]);
  const seqConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_hip"), lm(f, "right_hip"),
        lm(f, "left_knee"), lm(f, "right_knee"),
      ])
    ) * camMul * (isFront ? 0.75 : 1.0)
  );
  const hipKneeAnkleSequencing: MetricObservation = {
    metricId: "hipKneeAnkleSequencing",
    score: seqScore,
    confidenceScore: seqConf,
    rawValue: null,
  };

  // ── forceDirection ─────────────────────────────────────────────────────────
  // Trunk angle at peak of takeoff (near last frame). Ideal: ~10° forward.
  const lastFrames = frames.slice(-Math.max(1, Math.floor(frames.length * 0.2)));
  const forceAngles = lastFrames.flatMap((frame) => {
    const lS = lm(frame, "left_shoulder");
    const rS = lm(frame, "right_shoulder");
    const lH = lm(frame, "left_hip");
    const rH = lm(frame, "right_hip");
    if (!lS || !rS || !lH || !rH) return [];
    return [segmentAngleFromVertical(midpoint(lH, rH), midpoint(lS, rS))];
  });
  const forceAngleVal = median(forceAngles);
  const forceConf = clamp(
    landmarkConfidence(
      lastFrames.flatMap((f) => [
        lm(f, "left_shoulder"), lm(f, "right_shoulder"),
        lm(f, "left_hip"), lm(f, "right_hip"),
      ])
    ) * camMul * (isFront ? 0.7 : 1.0)
  );
  const forceDirection: MetricObservation = {
    metricId: "forceDirection",
    score: angleScore(forceAngleVal, 10, 30),
    confidenceScore: forceConf,
    rawValue: Math.round(forceAngleVal * 10) / 10,
  };

  // ── trunkPosition ──────────────────────────────────────────────────────────
  // Average trunk angle during takeoff phase. Ideal: slight forward lean ~10°.
  const trunkAngles = frames.flatMap((frame) => {
    const lS = lm(frame, "left_shoulder"); const rS = lm(frame, "right_shoulder");
    const lH = lm(frame, "left_hip"); const rH = lm(frame, "right_hip");
    if (!lS || !rS || !lH || !rH) return [];
    return [segmentAngleFromVertical(midpoint(lH, rH), midpoint(lS, rS))];
  });
  const trunkMedian = median(trunkAngles);
  const trunkConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_shoulder"), lm(f, "right_shoulder"),
        lm(f, "left_hip"), lm(f, "right_hip"),
      ])
    ) * camMul
  );
  const trunkPosition: MetricObservation = {
    metricId: "trunkPosition",
    score: angleScore(trunkMedian, 10, 25),
    confidenceScore: trunkConf,
    rawValue: Math.round(trunkMedian * 10) / 10,
  };

  // ── symmetryBalance ────────────────────────────────────────────────────────
  // Left-right knee angle difference. Ideal: <5°.
  const symScores = frames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip"); const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee"); const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle"); const rAnkle = lm(frame, "right_ankle");
    if (!lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    const diff = Math.abs(
      jointAngle(lHip, lKnee, lAnkle) - jointAngle(rHip, rKnee, rAnkle)
    );
    return [clamp(100 - diff * 2.5)];
  });
  const symConf = clamp(
    landmarkConfidence(
      frames.flatMap((f) => [
        lm(f, "left_knee"), lm(f, "right_knee"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const symmetryBalance: MetricObservation = {
    metricId: "symmetryBalance",
    score: median(symScores.length > 0 ? symScores : [70]),
    confidenceScore: symConf,
    rawValue: null,
  };

  // ── takeoffCoordination ────────────────────────────────────────────────────
  // Full extension at peak: knee angle at last frame. Ideal: >160°.
  const takeoffAngles = lastFrames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip"); const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee"); const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle"); const rAnkle = lm(frame, "right_ankle");
    if (!lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    return [(jointAngle(lHip, lKnee, lAnkle) + jointAngle(rHip, rKnee, rAnkle)) / 2];
  });
  const peakKnee = Math.max(...takeoffAngles, 100);
  const takeoffConf = clamp(
    landmarkConfidence(
      lastFrames.flatMap((f) => [
        lm(f, "left_hip"), lm(f, "right_hip"),
        lm(f, "left_knee"), lm(f, "right_knee"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul * (isFront ? 0.75 : 1.0)
  );
  const takeoffCoordination: MetricObservation = {
    metricId: "takeoffCoordination",
    score: clamp(((peakKnee - 100) / 80) * 100),
    confidenceScore: takeoffConf,
    rawValue: Math.round(peakKnee * 10) / 10,
  };

  // ── landingPreparation ─────────────────────────────────────────────────────
  // Body position in the last 20% of frames: slight hip flexion ready for landing.
  // Ideal: knee partially flexed ~150° (not locked straight).
  const prepAngles = lastFrames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip"); const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee"); const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle"); const rAnkle = lm(frame, "right_ankle");
    if (!lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    return [(jointAngle(lHip, lKnee, lAnkle) + jointAngle(rHip, rKnee, rAnkle)) / 2];
  });
  const prepMedian = median(prepAngles.length > 0 ? prepAngles : [150]);
  const prepConf = clamp(
    landmarkConfidence(
      lastFrames.flatMap((f) => [
        lm(f, "left_knee"), lm(f, "right_knee"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const landingPreparation: MetricObservation = {
    metricId: "landingPreparation",
    score: angleScore(prepMedian, 150, 40),
    confidenceScore: prepConf,
    rawValue: Math.round(prepMedian * 10) / 10,
  };

  const allObservations = [
    loadingPosition, armSwingTiming, hipKneeAnkleSequencing, forceDirection,
    trunkPosition, symmetryBalance, takeoffCoordination, landingPreparation,
  ];

  const overallConfidence = clamp(
    (allObservations.reduce((sum, m) => sum + (m.confidenceScore ?? 0), 0) /
      allObservations.length) *
      camMul
  );

  return { metricObservations: allObservations, overallConfidence, notes };
}

/**
 * Landing Mechanics
 *
 * Preferred angle: front_45. Side also useful. Low-confidence at front.
 *
 * Metric IDs:
 *   footContactPosition, kneeTracking, hipControl, trunkControl,
 *   pelvicStability, symmetry, softnessForceAbsorptionProxy, recoveryBalance
 */
function extractLandingMechanics(
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): LandmarkExtractionResult {
  const notes: string[] = [];

  if (cameraAngle === "front") {
    notes.push(
      "Front angle detected. Depth-heavy absorption scoring carries lower confidence from this view."
    );
  }

  const camMul = cameraConfidenceMultiplier(cameraAngle);

  // Contact frames = first 30% (the landing/absorption phase)
  const contactEnd = Math.max(2, Math.floor(frames.length * 0.35));
  const contactFrames = frames.slice(0, contactEnd);

  // ── footContactPosition ────────────────────────────────────────────────────
  // Horizontal distance from ankle to hip midpoint at contact.
  // Ideal: foot under or slightly ahead of hip (~0 offset).
  const contactOffsets = contactFrames.flatMap((frame) => {
    const lH = lm(frame, "left_hip"); const rH = lm(frame, "right_hip");
    const lA = lm(frame, "left_ankle"); const rA = lm(frame, "right_ankle");
    if (!lH || !rH || !lA || !rA) return [];
    const hipMid = midpoint(lH, rH);
    const ankleMid = midpoint(lA, rA);
    return [Math.abs(ankleMid.x - hipMid.x)];
  });
  const medianOffset = median(contactOffsets.length > 0 ? contactOffsets : [0.05]);
  const footContactConf = clamp(
    landmarkConfidence(
      contactFrames.flatMap((f) => [
        lm(f, "left_hip"), lm(f, "right_hip"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const footContactPosition: MetricObservation = {
    metricId: "footContactPosition",
    score: clamp(100 - (medianOffset / 0.06) * 60),
    confidenceScore: footContactConf,
    rawValue: Math.round(medianOffset * 1000) / 1000,
  };

  // ── kneeTracking ───────────────────────────────────────────────────────────
  // Knee x-position relative to ankle x-position: should be over the foot.
  // In front view: knee and ankle x should be close (knee not caving in).
  const kneeTrackScores = contactFrames.flatMap((frame) => {
    const lK = lm(frame, "left_knee"); const rK = lm(frame, "right_knee");
    const lA = lm(frame, "left_ankle"); const rA = lm(frame, "right_ankle");
    if (!lK || !rK || !lA || !rA) return [];
    const lDev = Math.abs(lK.x - lA.x);
    const rDev = Math.abs(rK.x - rA.x);
    return [clamp(100 - ((lDev + rDev) / 2 / 0.04) * 60)];
  });
  const kneeTrackConf = clamp(
    landmarkConfidence(
      contactFrames.flatMap((f) => [
        lm(f, "left_knee"), lm(f, "right_knee"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const kneeTracking: MetricObservation = {
    metricId: "kneeTracking",
    score: median(kneeTrackScores.length > 0 ? kneeTrackScores : [75]),
    confidenceScore: kneeTrackConf,
    rawValue: null,
  };

  // ── hipControl ─────────────────────────────────────────────────────────────
  // Hip stability during landing: vertical variance of hip midpoint.
  const hipYValues = contactFrames.flatMap((f) => {
    const lH = lm(f, "left_hip"); const rH = lm(f, "right_hip");
    if (!lH || !rH) return [];
    return [(lH.y + rH.y) / 2];
  });
  let hipControlScore = 70;
  if (hipYValues.length >= 2) {
    const mean = hipYValues.reduce((s, v) => s + v, 0) / hipYValues.length;
    const stdDev = Math.sqrt(hipYValues.reduce((s, v) => s + (v - mean) ** 2, 0) / hipYValues.length);
    hipControlScore = clamp(100 - (stdDev / 0.02) * 30);
  }
  const hipControlConf = clamp(
    landmarkConfidence(
      contactFrames.flatMap((f) => [lm(f, "left_hip"), lm(f, "right_hip")])
    ) * camMul * (cameraAngle === "front" ? 0.75 : 1.0)
  );
  const hipControl: MetricObservation = {
    metricId: "hipControl",
    score: hipControlScore,
    confidenceScore: hipControlConf,
    rawValue: null,
  };

  // ── trunkControl ───────────────────────────────────────────────────────────
  // Trunk angle at landing contact. Ideal: slight forward lean ~15°.
  const trunkAngles = contactFrames.flatMap((frame) => {
    const lS = lm(frame, "left_shoulder"); const rS = lm(frame, "right_shoulder");
    const lH = lm(frame, "left_hip"); const rH = lm(frame, "right_hip");
    if (!lS || !rS || !lH || !rH) return [];
    return [segmentAngleFromVertical(midpoint(lH, rH), midpoint(lS, rS))];
  });
  const trunkMedian = median(trunkAngles);
  const trunkConf = clamp(
    landmarkConfidence(
      contactFrames.flatMap((f) => [
        lm(f, "left_shoulder"), lm(f, "right_shoulder"),
        lm(f, "left_hip"), lm(f, "right_hip"),
      ])
    ) * camMul
  );
  const trunkControl: MetricObservation = {
    metricId: "trunkControl",
    score: angleScore(trunkMedian, 15, 25),
    confidenceScore: trunkConf,
    rawValue: Math.round(trunkMedian * 10) / 10,
  };

  // ── pelvicStability ────────────────────────────────────────────────────────
  // Left-right hip height difference (Trendelenburg): should be minimal.
  const hipDropScores = contactFrames.flatMap((frame) => {
    const lH = lm(frame, "left_hip"); const rH = lm(frame, "right_hip");
    if (!lH || !rH) return [];
    const drop = Math.abs(lH.y - rH.y);
    return [clamp(100 - (drop / 0.03) * 50)];
  });
  const pelvicConf = clamp(
    landmarkConfidence(
      contactFrames.flatMap((f) => [lm(f, "left_hip"), lm(f, "right_hip")])
    ) * camMul
  );
  const pelvicStability: MetricObservation = {
    metricId: "pelvicStability",
    score: median(hipDropScores.length > 0 ? hipDropScores : [70]),
    confidenceScore: pelvicConf,
    rawValue: null,
  };

  // ── symmetry ───────────────────────────────────────────────────────────────
  // Left-right knee angle difference at landing contact.
  const symScores = contactFrames.flatMap((frame) => {
    const lHip = lm(frame, "left_hip"); const rHip = lm(frame, "right_hip");
    const lKnee = lm(frame, "left_knee"); const rKnee = lm(frame, "right_knee");
    const lAnkle = lm(frame, "left_ankle"); const rAnkle = lm(frame, "right_ankle");
    if (!lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) return [];
    const diff = Math.abs(
      jointAngle(lHip, lKnee, lAnkle) - jointAngle(rHip, rKnee, rAnkle)
    );
    return [clamp(100 - diff * 3)];
  });
  const symConf = clamp(
    landmarkConfidence(
      contactFrames.flatMap((f) => [
        lm(f, "left_knee"), lm(f, "right_knee"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul
  );
  const symmetry: MetricObservation = {
    metricId: "symmetry",
    score: median(symScores.length > 0 ? symScores : [70]),
    confidenceScore: symConf,
    rawValue: null,
  };

  // ── softnessForceAbsorptionProxy ────────────────────────────────────────────
  // Peak knee flexion during landing (lower = softer landing = better absorption).
  // Ideal: knee reaches 90-110° during absorption.
  const peakFlexion = Math.min(
    ...contactFrames.flatMap((frame) => {
      const lH = lm(frame, "left_hip"); const rH = lm(frame, "right_hip");
      const lK = lm(frame, "left_knee"); const rK = lm(frame, "right_knee");
      const lA = lm(frame, "left_ankle"); const rA = lm(frame, "right_ankle");
      if (!lH || !rH || !lK || !rK || !lA || !rA) return [];
      return [(jointAngle(lH, lK, lA) + jointAngle(rH, rK, rA)) / 2];
    }),
    180
  );
  const softnessConf = clamp(
    landmarkConfidence(
      contactFrames.flatMap((f) => [
        lm(f, "left_hip"), lm(f, "right_hip"),
        lm(f, "left_knee"), lm(f, "right_knee"),
        lm(f, "left_ankle"), lm(f, "right_ankle"),
      ])
    ) * camMul * (cameraAngle === "front" ? 0.7 : 1.0)
  );
  const softnessForceAbsorptionProxy: MetricObservation = {
    metricId: "softnessForceAbsorptionProxy",
    score: angleScore(peakFlexion, 100, 40),
    confidenceScore: softnessConf,
    rawValue: Math.round(peakFlexion * 10) / 10,
  };

  // ── recoveryBalance ────────────────────────────────────────────────────────
  // Stability in the final 30% of frames (post-contact recovery).
  const recoveryFrames = frames.slice(Math.floor(frames.length * 0.6));
  const recHipX = recoveryFrames.flatMap((f) => {
    const lH = lm(f, "left_hip"); const rH = lm(f, "right_hip");
    if (!lH || !rH) return [];
    return [(lH.x + rH.x) / 2];
  });
  let recoveryScore = 70;
  if (recHipX.length >= 2) {
    const mean = recHipX.reduce((s, v) => s + v, 0) / recHipX.length;
    const stdDev = Math.sqrt(recHipX.reduce((s, v) => s + (v - mean) ** 2, 0) / recHipX.length);
    recoveryScore = clamp(100 - (stdDev / 0.015) * 40);
  }
  const recoveryConf = clamp(
    landmarkConfidence(
      recoveryFrames.flatMap((f) => [lm(f, "left_hip"), lm(f, "right_hip")])
    ) * camMul
  );
  const recoveryBalance: MetricObservation = {
    metricId: "recoveryBalance",
    score: recoveryScore,
    confidenceScore: recoveryConf,
    rawValue: null,
  };

  const allObservations = [
    footContactPosition, kneeTracking, hipControl, trunkControl,
    pelvicStability, symmetry, softnessForceAbsorptionProxy, recoveryBalance,
  ];

  const overallConfidence = clamp(
    (allObservations.reduce((sum, m) => sum + (m.confidenceScore ?? 0), 0) /
      allObservations.length) *
      camMul
  );

  return { metricObservations: allObservations, overallConfidence, notes };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Extracts biomechanical metrics from a pose frame series for the given movement.
 *
 * Returns `null` when the frame count is below `MIN_FRAMES_REQUIRED` — the caller
 * should route to manual review in that case.
 */
export function extractMetricsFromFrames(
  movementId: MovementId,
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): LandmarkExtractionResult | null {
  if (frames.length < MIN_FRAMES_REQUIRED) {
    return null;
  }

  let extraction: LandmarkExtractionResult | null = null;

  if (movementId === "first-step-acceleration") {
    extraction = extractFirstStepAcceleration(frames, cameraAngle);
  } else if (movementId === "sprint-mechanics") {
    extraction = extractSprintMechanics(frames, cameraAngle);
  } else if (movementId === "basic-jump-takeoff") {
    extraction = extractBasicJumpTakeoff(frames, cameraAngle);
  } else if (movementId === "landing-mechanics") {
    extraction = extractLandingMechanics(frames, cameraAngle);
  }

  if (extraction === null) {
    return null;
  }

  const phaseSegmentation = segmentMovementPhases({
    movementId,
    cameraAngle,
    frames,
  });
  const phaseSummary =
    phaseSegmentation.events.length > 0
      ? phaseSegmentation.events
          .map(
            (event) =>
              `${event.phaseId}@${Math.round(event.timestampMs)}ms(c=${event.confidenceScore})`
          )
          .join(", ")
      : "none";
  const temporalFeatures = deriveJointMapTemporalFeatures({
    movementId,
    frames,
    phaseEvents: phaseSegmentation.events,
  });
  const evidenceGraph = buildJointMapEvidenceGraph({
    movementId,
    cameraAngle,
    frames,
    metricObservations: extraction.metricObservations,
    phaseEvents: phaseSegmentation.events,
    temporalFeatures,
  });
  const claimGuards = evidenceGraph.warnings.filter((warning) =>
    warning.includes("claim guard:")
  );

  return {
    ...extraction,
    phaseEvents: phaseSegmentation.events,
    evidenceGraph,
    temporalFeatures,
    notes: [
      ...extraction.notes,
      `Video-derived phase proxies: ${phaseSummary}.`,
      `Evidence graph tiers: minimum=${evidenceGraph.minimumMeasurementTier}; precision=${evidenceGraph.precisionMeasurementTier}.`,
      `Temporal diagnostics: quality=${temporalFeatures.quality}; approxHz=${temporalFeatures.approximateSamplingHz ?? "unknown"}; maxGapMs=${temporalFeatures.maxFrameGapMs ?? "unknown"}.`,
      ...claimGuards.map((guard) => `Evidence guard: ${guard}`),
      ...phaseSegmentation.notes,
    ],
  };
}
