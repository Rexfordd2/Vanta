import { describe, expect, it } from "vitest";
import { segmentMovementPhases } from "@/modules/joint-map";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

interface FrameShape {
  hipX?: number;
  hipY?: number;
  kneeAngle?: number;
  leftAnkleY?: number;
  rightAnkleY?: number;
}

function frame(
  index: number,
  shape: FrameShape = {},
  intervalMs = 50
): LandmarkFrame {
  const hipX = shape.hipX ?? 0.5;
  const hipY = shape.hipY ?? 0.4;
  const kneeAngle = shape.kneeAngle ?? 170;
  const radians = (kneeAngle * Math.PI) / 180;
  const lowerLegLength = 0.18;
  const kneeY = hipY + 0.18;
  const ankleDx = Math.sin(radians) * lowerLegLength;
  const ankleDy = -Math.cos(radians) * lowerLegLength;
  const visibility = 0.98;

  const leftHipX = hipX - 0.05;
  const rightHipX = hipX + 0.05;
  const leftKneeX = leftHipX;
  const rightKneeX = rightHipX;

  return {
    frameIndex: index,
    timestampMs: index * intervalMs,
    landmarks: {
      left_shoulder: {
        x: hipX - 0.06,
        y: hipY - 0.2,
        visibility,
      },
      right_shoulder: {
        x: hipX + 0.06,
        y: hipY - 0.2,
        visibility,
      },
      left_elbow: {
        x: hipX - 0.1,
        y: hipY - 0.08,
        visibility,
      },
      right_elbow: {
        x: hipX + 0.1,
        y: hipY - 0.08,
        visibility,
      },
      left_wrist: {
        x: hipX - 0.12,
        y: hipY + 0.04,
        visibility,
      },
      right_wrist: {
        x: hipX + 0.12,
        y: hipY + 0.04,
        visibility,
      },
      left_hip: {
        x: leftHipX,
        y: hipY,
        visibility,
      },
      right_hip: {
        x: rightHipX,
        y: hipY,
        visibility,
      },
      left_knee: {
        x: leftKneeX,
        y: kneeY,
        visibility,
      },
      right_knee: {
        x: rightKneeX,
        y: kneeY,
        visibility,
      },
      left_ankle: {
        x: leftKneeX + ankleDx,
        y: shape.leftAnkleY ?? kneeY + ankleDy,
        visibility,
      },
      right_ankle: {
        x: rightKneeX - ankleDx,
        y: shape.rightAnkleY ?? kneeY + ankleDy,
        visibility,
      },
      left_heel: {
        x: leftKneeX + ankleDx - 0.01,
        y: (shape.leftAnkleY ?? kneeY + ankleDy) + 0.01,
        visibility,
      },
      right_heel: {
        x: rightKneeX - ankleDx + 0.01,
        y: (shape.rightAnkleY ?? kneeY + ankleDy) + 0.01,
        visibility,
      },
      left_foot_index: {
        x: leftKneeX + ankleDx + 0.03,
        y: (shape.leftAnkleY ?? kneeY + ankleDy) + 0.01,
        visibility,
      },
      right_foot_index: {
        x: rightKneeX - ankleDx - 0.03,
        y: (shape.rightAnkleY ?? kneeY + ankleDy) + 0.01,
        visibility,
      },
    },
  };
}

function phaseIds(result: ReturnType<typeof segmentMovementPhases>) {
  return result.events.map((event) => event.phaseId);
}

describe("joint-map phase segmentation", () => {
  it("derives ordered jump phase proxies from pelvis reversal and extension", () => {
    const hipY = [0.5, 0.5, 0.52, 0.56, 0.61, 0.63, 0.58, 0.51, 0.44, 0.4, 0.38];
    const frames = hipY.map((value, index) =>
      frame(index, {
        hipY: value,
        kneeAngle: index >= 7 ? 170 : 145,
      })
    );

    const result = segmentMovementPhases({
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      frames,
    });

    expect(result.complete).toBe(true);
    expect(result.proxy).toBe(true);
    expect(phaseIds(result)).toEqual([
      "countermovement",
      "reversal",
      "propulsion",
      "takeoff",
    ]);
    expect(result.events.map((event) => event.timestampMs)).toEqual(
      [...result.events.map((event) => event.timestampMs)].sort((a, b) => a - b)
    );
    expect(result.events.every((event) => event.proxy)).toBe(true);
    expect(result.notes.join(" ")).toContain("video-derived kinematic proxies");
  });

  it("uses rapid flexion and maximum knee flexion as landing phase proxies", () => {
    const kneeAngles = [170, 168, 160, 145, 120, 98, 98, 98, 98, 98, 98, 98];
    const hipY = [0.35, 0.38, 0.43, 0.5, 0.56, 0.6, 0.61, 0.61, 0.61, 0.61, 0.61, 0.61];
    const frames = kneeAngles.map((kneeAngle, index) =>
      frame(index, { kneeAngle, hipY: hipY[index] })
    );

    const result = segmentMovementPhases({
      movementId: "landing-mechanics",
      cameraAngle: "front_45",
      frames,
    });

    expect(result.complete).toBe(true);
    expect(phaseIds(result)).toEqual([
      "pre_contact",
      "initial_contact",
      "peak_absorption",
      "stabilization",
    ]);
    expect(
      result.events.find((event) => event.phaseId === "initial_contact")?.method
    ).toContain("proxy");
    expect(
      result.events.find((event) => event.phaseId === "peak_absorption")?.method
    ).toBe("maximum_knee_flexion_proxy");
  });

  it("derives first-step phases without claiming exact toe-off or ground contact", () => {
    const hipX = [0.3, 0.3, 0.31, 0.34, 0.4, 0.49, 0.57, 0.64, 0.7, 0.75, 0.8];
    const ankleY = [0.9, 0.9, 0.85, 0.75, 0.65, 0.55, 0.6, 0.75, 0.92, 0.82, 0.75];
    const frames = hipX.map((value, index) => {
      const base = frame(index, {
        hipX: value,
        hipY: 0.42,
        kneeAngle: 165,
        leftAnkleY: ankleY[index],
        rightAnkleY: 0.82,
      });
      base.landmarks.left_ankle = {
        ...base.landmarks.left_ankle!,
        x: value + 0.16,
      };
      base.landmarks.right_ankle = {
        ...base.landmarks.right_ankle!,
        x: value - 0.08,
      };
      return base;
    });

    const result = segmentMovementPhases({
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      frames,
    });

    expect(result.complete).toBe(true);
    expect(phaseIds(result)).toEqual([
      "set",
      "first_movement",
      "launch",
      "first_contact",
    ]);
    expect(
      result.events.find((event) => event.phaseId === "launch")?.evidence.join(" ")
    ).toContain("exact toe-off is not claimed");
  });

  it("resolves a repeated sprint foot cycle into contact-to-contact proxies", () => {
    const leftAnkleY = [0.7, 0.82, 0.94, 0.82, 0.65, 0.55, 0.65, 0.82, 0.94, 0.82, 0.68];
    const frames = leftAnkleY.map((value, index) =>
      frame(index, {
        hipX: 0.42 + index * 0.025,
        hipY: 0.4,
        kneeAngle: 165,
        leftAnkleY: value,
        rightAnkleY: 0.78,
      })
    );

    const result = segmentMovementPhases({
      movementId: "sprint-mechanics",
      cameraAngle: "side",
      frames,
    });

    expect(result.complete).toBe(true);
    expect(phaseIds(result)).toEqual([
      "contact",
      "stance",
      "toe_off",
      "swing",
      "next_contact",
    ]);
    expect(result.confidenceScore).toBeGreaterThan(40);
    expect(result.events.every((event) => event.evidenceClass === "derived")).toBe(true);
  });

  it("returns no invented phases when temporal coverage is below the contract", () => {
    const frames = Array.from({ length: 6 }, (_, index) =>
      frame(index, { hipY: 0.5 + index * 0.01 }, 10)
    );

    const result = segmentMovementPhases({
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      frames,
    });

    expect(result.complete).toBe(false);
    expect(result.events).toHaveLength(0);
    expect(result.confidenceScore).toBe(0);
    expect(result.notes.join(" ")).toContain("at least 120 ms");
  });

  it("preserves source frame indices and timestamps after sorting input frames", () => {
    const frames = [
      frame(3, { hipY: 0.56 }),
      frame(0, { hipY: 0.5 }),
      frame(1, { hipY: 0.5 }),
      frame(2, { hipY: 0.52 }),
      frame(4, { hipY: 0.62 }),
      frame(5, { hipY: 0.58 }),
      frame(6, { hipY: 0.5, kneeAngle: 170 }),
      frame(7, { hipY: 0.44, kneeAngle: 170 }),
    ];

    const result = segmentMovementPhases({
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      frames,
    });

    for (const event of result.events) {
      const source = frames.find((candidate) => candidate.frameIndex === event.frameIndex);
      expect(source?.timestampMs).toBe(event.timestampMs);
    }
  });
});


describe("joint-map phase camera confidence", () => {
  it("uses the movement-specific preferred view for landing confidence", () => {
    const kneeAngles = [170, 168, 160, 145, 120, 98, 98, 98, 98, 98, 98, 98];
    const hipY = [0.35, 0.38, 0.43, 0.5, 0.56, 0.6, 0.61, 0.61, 0.61, 0.61, 0.61, 0.61];
    const frames = kneeAngles.map((kneeAngle, index) =>
      frame(index, { kneeAngle, hipY: hipY[index] })
    );

    const front45 = segmentMovementPhases({
      movementId: "landing-mechanics",
      cameraAngle: "front_45",
      frames,
    });
    const side = segmentMovementPhases({
      movementId: "landing-mechanics",
      cameraAngle: "side",
      frames,
    });

    expect(front45.complete).toBe(true);
    expect(side.complete).toBe(true);
    expect(front45.confidenceScore).toBeGreaterThan(side.confidenceScore);
  });
});
