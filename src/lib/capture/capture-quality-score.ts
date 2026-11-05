import type { CaptureReadinessSnapshot, ReadinessStatus } from "@/lib/capture/capture-readiness";
import type { JointMapPoseSnapshot } from "@/lib/capture/capture-joint-map";
import type { AnalysisCameraAngle } from "@/types/analysis";

export type CaptureQualityBand =
  | "good"
  | "usable"
  | "risky"
  | "likely_ungradable";

export interface CaptureQualityScoreResult {
  score: number;
  band: CaptureQualityBand;
  warnings: string[];
}

function statusToPoints(status: ReadinessStatus | undefined): number {
  if (!status || status === "checking") return 50;
  if (status === "good") return 100;
  if (status === "warning") return 60;
  return 20;
}

function indicatorStatus(
  snapshot: CaptureReadinessSnapshot | null | undefined,
  id: string
): ReadinessStatus | undefined {
  return snapshot?.indicators.find((i) => i.id === id)?.status;
}

function weightedAverage(
  items: Array<{ weight: number; points: number }>
): number {
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight <= 0) return 50;
  const weighted = items.reduce((sum, item) => sum + item.weight * item.points, 0);
  return Math.round(weighted / totalWeight);
}

function bodyVisibilityPoints(
  readiness: CaptureReadinessSnapshot | null | undefined,
  jointMap: JointMapPoseSnapshot | null | undefined
): number {
  const readinessIds = ["full_body", "shoulders_hips", "ankles"] as const;
  const readinessPoints = readinessIds.map((id) =>
    statusToPoints(indicatorStatus(readiness, id))
  );
  let jointPoints = 50;
  if (jointMap) {
    if (jointMap.fullBodyVisible) jointPoints = 100;
    else if (jointMap.headTorsoHipsVisible && jointMap.anklesVisible) jointPoints = 70;
    else if (jointMap.visibleJointCount >= 6) jointPoints = 45;
    else jointPoints = 15;
  }
  const readinessAvg =
    readinessPoints.reduce((a, b) => a + b, 0) / Math.max(readinessPoints.length, 1);
  return Math.round(readinessAvg * 0.6 + jointPoints * 0.4);
}

function durationPoints(durationMs: number | null | undefined): number {
  if (durationMs == null) return 70;
  if (durationMs < 1500) return 25;
  if (durationMs < 3000) return 55;
  if (durationMs > 120_000) return 40;
  return 100;
}

function cameraAnglePoints(angle: AnalysisCameraAngle): number {
  if (angle === "side" || angle === "front" || angle === "front_45") return 100;
  if (angle === "three_quarter" || angle === "rear_45") return 75;
  return 50;
}

export function captureQualityBand(score: number): CaptureQualityBand {
  if (score >= 80) return "good";
  if (score >= 60) return "usable";
  if (score >= 30) return "risky";
  return "likely_ungradable";
}

export function captureQualityBandLabel(band: CaptureQualityBand): string {
  switch (band) {
    case "good":
      return "Good";
    case "usable":
      return "Usable";
    case "risky":
      return "Risky";
    case "likely_ungradable":
      return "Likely ungradable";
  }
}

export function computeCaptureQualityScore(input: {
  readinessSnapshot?: CaptureReadinessSnapshot | null;
  jointMapSnapshot?: JointMapPoseSnapshot | null;
  cameraAngle: AnalysisCameraAngle;
  durationMs?: number | null;
  isRecording?: boolean;
}): CaptureQualityScoreResult {
  const { readinessSnapshot, jointMapSnapshot, cameraAngle, durationMs, isRecording } =
    input;

  const score = weightedAverage([
    { weight: 25, points: bodyVisibilityPoints(readinessSnapshot, jointMapSnapshot) },
    {
      weight: 15,
      points: Math.round(
        (statusToPoints(indicatorStatus(readinessSnapshot, "centered")) +
          statusToPoints(indicatorStatus(readinessSnapshot, "distance"))) /
          2
      ),
    },
    { weight: 15, points: statusToPoints(indicatorStatus(readinessSnapshot, "lighting")) },
    { weight: 10, points: statusToPoints(indicatorStatus(readinessSnapshot, "stable")) },
    {
      weight: 5,
      points: isRecording
        ? 80
        : statusToPoints(indicatorStatus(readinessSnapshot, "motion")),
    },
    { weight: 10, points: cameraAnglePoints(cameraAngle) },
    { weight: 10, points: durationPoints(durationMs) },
    { weight: 10, points: statusToPoints(indicatorStatus(readinessSnapshot, "angle")) },
  ]);

  const warnings: string[] = [];
  if (readinessSnapshot?.poorReasons?.length) {
    warnings.push(...readinessSnapshot.poorReasons.slice(0, 4));
  }
  if (jointMapSnapshot && !jointMapSnapshot.fullBodyVisible) {
    warnings.push("Full body not visible in frame.");
  }
  if (indicatorStatus(readinessSnapshot, "lighting") === "bad") {
    warnings.push("Lighting is too dim for reliable grading.");
  }
  if (indicatorStatus(readinessSnapshot, "stable") === "bad") {
    warnings.push("Camera is too shaky.");
  }
  if (durationMs != null && durationMs < 3000) {
    warnings.push("Clip may be too short for analysis.");
  }
  if (!readinessSnapshot) {
    warnings.push("Setup quality was not measured before upload.");
  }

  const band = captureQualityBand(score);
  return {
    score,
    band,
    warnings: [...new Set(warnings)],
  };
}

export function shouldWarnBeforeSubmit(score: number): boolean {
  return score < 60;
}
