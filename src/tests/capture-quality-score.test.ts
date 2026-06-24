import { describe, expect, it } from "vitest";
import {
  captureQualityBand,
  captureQualityBandLabel,
  computeCaptureQualityScore,
  shouldWarnBeforeSubmit,
} from "@/lib/capture/capture-quality-score";
import type { CaptureReadinessSnapshot } from "@/lib/capture/capture-readiness";

function goodSnapshot(): CaptureReadinessSnapshot {
  const good = { status: "good" as const, label: "x", id: "x" };
  return {
    indicators: [
      { id: "full_body", label: "Full body", status: "good" },
      { id: "shoulders_hips", label: "Shoulders", status: "good" },
      { id: "ankles", label: "Ankles", status: "good" },
      { id: "centered", label: "Centered", status: "good" },
      { id: "distance", label: "Distance", status: "good" },
      { id: "lighting", label: "Lighting", status: "good" },
      { id: "stable", label: "Stable", status: "good" },
      { id: "motion", label: "Motion", status: "good" },
      { id: "angle", label: "Angle", status: "good" },
      { id: "rhythm", label: "Rhythm", status: "good" },
    ],
    overall: "good",
    poorReasons: [],
    isExtremelyBad: false,
  };
}

function poorSnapshot(): CaptureReadinessSnapshot {
  return {
    indicators: [
      { id: "full_body", label: "Full body", status: "bad", helperText: "Step back" },
      { id: "shoulders_hips", label: "Shoulders", status: "bad" },
      { id: "ankles", label: "Ankles", status: "bad" },
      { id: "centered", label: "Centered", status: "bad" },
      { id: "distance", label: "Distance", status: "bad" },
      { id: "lighting", label: "Lighting", status: "bad", helperText: "Too dark" },
      { id: "stable", label: "Stable", status: "bad" },
      { id: "motion", label: "Motion", status: "warning" },
      { id: "angle", label: "Angle", status: "warning" },
      { id: "rhythm", label: "Rhythm", status: "checking" },
    ],
    overall: "bad",
    poorReasons: ["Lighting is too dim", "Full body not visible"],
    isExtremelyBad: true,
  };
}

describe("capture quality score", () => {
  it("scores good setup in 80-100 band", () => {
    const result = computeCaptureQualityScore({
      readinessSnapshot: goodSnapshot(),
      jointMapSnapshot: {
        landmarks: null,
        quality: "good",
        visibleJointCount: 12,
        fullBodyVisible: true,
        headTorsoHipsVisible: true,
        anklesVisible: true,
        centered: true,
        tooClose: false,
        helperText: null,
      },
      cameraAngle: "side",
      durationMs: 8000,
    });
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(captureQualityBand(result.score)).toBe("good");
    expect(captureQualityBandLabel(result.band)).toBe("Good");
  });

  it("scores poor setup below usable threshold", () => {
    const result = computeCaptureQualityScore({
      readinessSnapshot: poorSnapshot(),
      jointMapSnapshot: {
        landmarks: null,
        quality: "bad",
        visibleJointCount: 3,
        fullBodyVisible: false,
        headTorsoHipsVisible: false,
        anklesVisible: false,
        centered: false,
        tooClose: true,
        helperText: "Move back",
      },
      cameraAngle: "rear",
      durationMs: 1000,
    });
    expect(result.score).toBeLessThan(60);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(shouldWarnBeforeSubmit(result.score)).toBe(true);
  });

  it("maps threshold bands", () => {
    expect(captureQualityBand(85)).toBe("good");
    expect(captureQualityBand(70)).toBe("usable");
    expect(captureQualityBand(45)).toBe("risky");
    expect(captureQualityBand(20)).toBe("likely_ungradable");
  });
});
