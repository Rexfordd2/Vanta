import { describe, expect, it } from "vitest";
import {
  assessJointMapCapture,
  JOINT_MAP_PRINCIPLES,
  selectCheapestMeasurementTier,
  JOINT_MAP_MOVEMENT_CONTRACTS,
} from "@/modules/joint-map";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

function frames(
  count: number,
  visibility = 0.95,
  intervalMs = 33
): LandmarkFrame[] {
  return Array.from({ length: count }, (_, frameIndex) => ({
    frameIndex,
    timestampMs: frameIndex * intervalMs,
    landmarks: {
      nose: { x: 0.5, y: 0.1, visibility },
      left_shoulder: { x: 0.4, y: 0.2, visibility },
      right_shoulder: { x: 0.6, y: 0.2, visibility },
      left_elbow: { x: 0.36, y: 0.34, visibility },
      right_elbow: { x: 0.64, y: 0.34, visibility },
      left_wrist: { x: 0.34, y: 0.47, visibility },
      right_wrist: { x: 0.66, y: 0.47, visibility },
      left_hip: { x: 0.45, y: 0.5, visibility },
      right_hip: { x: 0.55, y: 0.5, visibility },
      left_knee: { x: 0.46, y: 0.7, visibility },
      right_knee: { x: 0.54, y: 0.7, visibility },
      left_ankle: { x: 0.47, y: 0.9, visibility },
      right_ankle: { x: 0.53, y: 0.9, visibility },
    },
  }));
}

describe("joint-map observability", () => {
  it("allows a strong preferred-view capture to reach scoring", () => {
    const assessment = assessJointMapCapture({
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      frames: frames(20),
    });

    expect(assessment.decision).toBe("score");
    expect(assessment.confidenceCap).toBe(95);
    expect(assessment.observabilityScore).toBeGreaterThanOrEqual(85);
  });

  it("forces limited front-view first-step evidence into review", () => {
    const assessment = assessJointMapCapture({
      movementId: "first-step-acceleration",
      cameraAngle: "front",
      frames: frames(20),
    });

    expect(assessment.decision).toBe("review");
    expect(assessment.confidenceCap).toBe(54);
    expect(assessment.cameraSupport).toBe("low-confidence");
  });

  it("requires recapture when the movement view is unsupported", () => {
    const assessment = assessJointMapCapture({
      movementId: "basic-jump-takeoff",
      cameraAngle: "rear",
      frames: frames(20),
    });

    expect(assessment.decision).toBe("recapture");
    expect(assessment.confidenceCap).toBe(29);
  });

  it("requires recapture when pose frame coverage is below the production minimum", () => {
    const assessment = assessJointMapCapture({
      movementId: "landing-mechanics",
      cameraAngle: "front_45",
      frames: frames(4),
    });

    expect(assessment.decision).toBe("recapture");
    expect(assessment.reasons.join(" ")).toContain("at least");
  });

  it("holds a capture for review when timestamps do not cover enough movement time", () => {
    const assessment = assessJointMapCapture({
      movementId: "sprint-mechanics",
      cameraAngle: "side",
      frames: frames(8, 0.95, 10),
    });

    expect(assessment.decision).toBe("review");
    expect(assessment.confidenceCap).toBe(54);
  });
});

describe("joint-map progressive precision", () => {
  it("keeps planar questions on the cheapest tier", () => {
    expect(
      selectCheapestMeasurementTier({ capabilities: ["planar_kinematics"] }).id
    ).toBe("single_view_2d");
  });

  it("escalates multi-planar questions only to dual-view 2D", () => {
    expect(
      selectCheapestMeasurementTier({
        capabilities: ["multi_planar_kinematics"],
      }).id
    ).toBe("dual_view_2d");
  });

  it("escalates 3D questions without paying for kinetic instrumentation", () => {
    expect(
      selectCheapestMeasurementTier({
        capabilities: ["three_dimensional_kinematics"],
      }).id
    ).toBe("multi_camera_3d");
  });

  it("requires the kinetic tier for ground-reaction-force questions", () => {
    expect(
      selectCheapestMeasurementTier({
        capabilities: ["ground_reaction_force"],
      }).id
    ).toBe("kinetics");
  });

  it("locks the evidence-governance principle set", () => {
    expect(JOINT_MAP_PRINCIPLES.map((principle) => principle.id)).toEqual([
      "observe-before-infer",
      "task-and-phase-first",
      "chain-over-joint",
      "time-series-over-keyframe",
      "repeatability-before-personalization",
      "kinematics-are-not-kinetics",
      "progressive-precision",
    ]);
  });
});


describe("joint-map movement contracts", () => {
  it("defines evidence requirements for every active Phase-1 movement", () => {
    expect(Object.keys(JOINT_MAP_MOVEMENT_CONTRACTS).sort()).toEqual(
      [
        "basic-jump-takeoff",
        "first-step-acceleration",
        "landing-mechanics",
        "sprint-mechanics",
      ].sort()
    );

    for (const contract of Object.values(JOINT_MAP_MOVEMENT_CONTRACTS)) {
      expect(contract.requiredLandmarks.length).toBeGreaterThanOrEqual(8);
      expect(contract.phases.length).toBeGreaterThanOrEqual(4);
      expect(contract.minimumFrames).toBeGreaterThanOrEqual(5);
      expect(contract.minimumTemporalSpanMs).toBeGreaterThanOrEqual(100);
    }
  });

  it("uses movement-required landmarks instead of global visibility alone", () => {
    const strongButIncomplete = frames(20).map((frame) => ({
      ...frame,
      landmarks: {
        left_shoulder: frame.landmarks.left_shoulder!,
        right_shoulder: frame.landmarks.right_shoulder!,
      },
    }));

    const assessment = assessJointMapCapture({
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      frames: strongButIncomplete,
    });

    expect(assessment.meanLandmarkVisibility).toBeGreaterThan(90);
    expect(assessment.requiredLandmarkVisibility).toBeLessThan(45);
    expect(assessment.decision).toBe("recapture");
  });
});
