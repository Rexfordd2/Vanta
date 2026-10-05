import { describe, expect, it } from "vitest";
import { planJointMapProcessing } from "@/modules/joint-map";
import type {
  JointMapCaptureAssessment,
  JointMapEvidenceGraph,
  JointMapPhaseEvent,
} from "@/modules/joint-map/types";

function assessment(
  overrides: Partial<JointMapCaptureAssessment> = {}
): JointMapCaptureAssessment {
  return {
    movementId: "landing-mechanics",
    cameraAngle: "front_45",
    observabilityScore: 92,
    confidenceCap: 95,
    decision: "score",
    frameCount: 20,
    temporalSpanMs: 600,
    approximateSamplingHz: 32,
    meanLandmarkVisibility: 94,
    requiredLandmarkVisibility: 94,
    cameraSupport: "preferred",
    scoringSupport: "full",
    reasons: ["Strong capture."],
    ...overrides,
  };
}

function graph(
  overrides: Partial<JointMapEvidenceGraph> = {}
): JointMapEvidenceGraph {
  return {
    movementId: "landing-mechanics",
    nodes: [],
    rootNodeIds: [],
    minimumMeasurementTier: "single_view_2d",
    precisionMeasurementTier: "dual_view_2d",
    warnings: [],
    ...overrides,
  };
}

function phaseEvent(phaseId: string, index: number): JointMapPhaseEvent {
  return {
    phaseId,
    label: phaseId,
    frameIndex: index,
    timestampMs: index * 50,
    confidenceScore: 80,
    evidenceClass: "derived",
    proxy: true,
    method: "test",
    evidence: ["synthetic"],
  };
}

const landingPhases = [
  phaseEvent("pre_contact", 0),
  phaseEvent("initial_contact", 1),
  phaseEvent("peak_absorption", 2),
  phaseEvent("stabilization", 3),
];

describe("joint-map cost-aware processing plan", () => {
  it("keeps a strong capture on the cheapest sufficient tier", () => {
    const plan = planJointMapProcessing({
      captureAssessment: assessment(),
      evidenceGraph: graph(),
      phaseEvents: landingPhases,
    });

    expect(plan.route).toBe("score_now");
    expect(plan.currentTier).toBe("single_view_2d");
    expect(plan.recommendedTier).toBe("single_view_2d");
    expect(plan.executeCurrentScoring).toBe(true);
    expect(plan.requestNewCapture).toBe(false);
    expect(plan.relativeCost).toBe("lowest");
    expect(plan.reasons.join(" ")).toContain(
      "optional precision upgrade"
    );
  });

  it("uses dual-view only when review-level evidence can benefit from more planes", () => {
    const plan = planJointMapProcessing({
      captureAssessment: assessment({
        decision: "review",
        confidenceCap: 54,
        observabilityScore: 66,
        cameraAngle: "front",
        cameraSupport: "low-confidence",
        scoringSupport: "limited",
        reasons: ["Front view is limited for this decision."],
      }),
      evidenceGraph: graph(),
      phaseEvents: landingPhases,
    });

    expect(plan.route).toBe("upgrade_capture");
    expect(plan.recommendedTier).toBe("dual_view_2d");
    expect(plan.relativeCost).toBe("low");
    expect(plan.executeCurrentScoring).toBe(false);
  });

  it("recaptures cheaply before escalating hardware when basic capture quality failed", () => {
    const plan = planJointMapProcessing({
      captureAssessment: assessment({
        decision: "recapture",
        observabilityScore: 38,
        confidenceCap: 29,
        requiredLandmarkVisibility: 30,
        reasons: ["Required landmarks were not visible."],
      }),
      evidenceGraph: graph(),
      phaseEvents: [],
    });

    expect(plan.route).toBe("recapture_same_tier");
    expect(plan.recommendedTier).toBe("single_view_2d");
    expect(plan.relativeCost).toBe("lowest");
    expect(plan.reasons.join(" ")).toContain(
      "before buying more precision"
    );
  });

  it("upgrades directly to kinetics only when the requested question requires force measurement", () => {
    const plan = planJointMapProcessing({
      captureAssessment: assessment(),
      evidenceGraph: graph(),
      phaseEvents: landingPhases,
      requiredCapabilities: ["ground_reaction_force"],
    });

    expect(plan.route).toBe("upgrade_capture");
    expect(plan.recommendedTier).toBe("kinetics");
    expect(plan.relativeCost).toBe("high");
    expect(plan.executeCurrentScoring).toBe(false);
  });

  it("selects calibrated multi-camera capture for explicitly 3D questions", () => {
    const plan = planJointMapProcessing({
      captureAssessment: assessment(),
      evidenceGraph: graph(),
      phaseEvents: landingPhases,
      requiredCapabilities: ["three_dimensional_kinematics"],
    });

    expect(plan.route).toBe("upgrade_capture");
    expect(plan.recommendedTier).toBe("multi_camera_3d");
    expect(plan.relativeCost).toBe("moderate");
  });

  it("uses coach review rather than paying for an upgrade when the evidence contract is still single-view", () => {
    const plan = planJointMapProcessing({
      captureAssessment: assessment({
        movementId: "first-step-acceleration",
        cameraAngle: "front",
        decision: "review",
        confidenceCap: 54,
        cameraSupport: "low-confidence",
        scoringSupport: "limited",
      }),
      evidenceGraph: graph({
        movementId: "first-step-acceleration",
        precisionMeasurementTier: "single_view_2d",
      }),
      phaseEvents: [
        phaseEvent("set", 0),
        phaseEvent("first_movement", 1),
        phaseEvent("launch", 2),
        phaseEvent("first_contact", 3),
      ],
    });

    expect(plan.route).toBe("coach_review");
    expect(plan.recommendedTier).toBe("single_view_2d");
    expect(plan.executeCurrentScoring).toBe(true);
    expect(plan.requestNewCapture).toBe(false);
  });
});
