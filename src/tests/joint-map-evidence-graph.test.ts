import { describe, expect, it } from "vitest";
import {
  buildJointMapEvidenceGraph,
  getJointMapMovementContract,
  getMetricEvidenceContract,
  JOINT_MAP_METRIC_EVIDENCE_CONTRACTS,
} from "@/modules/joint-map";
import { getMovementProfile } from "@/modules/movement-profiles";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { JointMapPhaseEvent } from "@/modules/joint-map/types";
import { MOVEMENT_IDS } from "@/types/movements";

const frames: LandmarkFrame[] = [
  {
    frameIndex: 0,
    timestampMs: 0,
    landmarks: {},
  },
  {
    frameIndex: 1,
    timestampMs: 200,
    landmarks: {},
  },
];

function phase(
  phaseId: string,
  timestampMs: number,
  frameIndex: number
): JointMapPhaseEvent {
  return {
    phaseId,
    label: phaseId,
    timestampMs,
    frameIndex,
    confidenceScore: 80,
    evidenceClass: "derived",
    proxy: true,
    method: "test-proxy",
    evidence: ["synthetic provenance fixture"],
  };
}

describe("joint-map metric evidence contracts", () => {
  it("covers every current Phase-1 movement metric exactly once", () => {
    for (const movementId of MOVEMENT_IDS) {
      const profileMetricIds = getMovementProfile(movementId).metricDefinitions
        .map((metric) => metric.id)
        .sort();
      const evidenceMetricIds = JOINT_MAP_METRIC_EVIDENCE_CONTRACTS[movementId]
        .map((metric) => metric.metricId)
        .sort();

      expect(evidenceMetricIds).toEqual(profileMetricIds);
      expect(new Set(evidenceMetricIds).size).toBe(evidenceMetricIds.length);
    }
  });

  it("references only declared phases for each movement", () => {
    for (const movementId of MOVEMENT_IDS) {
      const declared = new Set(
        getJointMapMovementContract(movementId).phases.map((phase) => phase.id)
      );

      for (const metric of JOINT_MAP_METRIC_EVIDENCE_CONTRACTS[movementId]) {
        expect(metric.phaseContextIds.length).toBeGreaterThan(0);
        expect(metric.landmarks.length).toBeGreaterThan(0);
        expect(metric.phaseContextIds.every((phaseId) => declared.has(phaseId))).toBe(
          true
        );
      }
    }
  });

  it("guards video-only force-like claims explicitly", () => {
    expect(
      getMetricEvidenceContract("basic-jump-takeoff", "forceDirection")?.claimGuard
    ).toContain("no ground-reaction-force vector");
    expect(
      getMetricEvidenceContract(
        "landing-mechanics",
        "softnessForceAbsorptionProxy"
      )?.claimGuard
    ).toContain("does not directly measure ground reaction force");
    expect(
      getMetricEvidenceContract("sprint-mechanics", "contactEfficiencyProxy")
        ?.claimGuard
    ).toContain("not direct ground-contact force");
  });
});

describe("joint-map evidence graph", () => {
  it("links landing metrics to capture evidence and phase context with a low-cost precision path", () => {
    const graph = buildJointMapEvidenceGraph({
      movementId: "landing-mechanics",
      cameraAngle: "front_45",
      frames,
      phaseEvents: [
        phase("pre_contact", 0, 0),
        phase("initial_contact", 50, 1),
        phase("peak_absorption", 100, 2),
        phase("stabilization", 150, 3),
      ],
      metricObservations: [
        {
          metricId: "kneeTracking",
          score: 78,
          confidenceScore: 84,
        },
        {
          metricId: "softnessForceAbsorptionProxy",
          score: 72,
          confidenceScore: 80,
        },
      ],
      temporalFeatures: {
        movementId: "landing-mechanics",
        quality: "usable",
        frameCount: 4,
        temporalSpanMs: 150,
        medianFrameIntervalMs: 50,
        approximateSamplingHz: 20,
        maxFrameGapMs: 50,
        timestampJitterRatio: 0,
        features: [
          {
            id: "contactToPeakAbsorptionProxyMs",
            label: "Contact to peak absorption",
            valueMs: 50,
            confidenceScore: 80,
            proxy: true,
            sourcePhaseIds: ["initial_contact", "peak_absorption"],
          },
        ],
        notes: [],
      },
    });

    expect(graph.minimumMeasurementTier).toBe("single_view_2d");
    expect(graph.precisionMeasurementTier).toBe("dual_view_2d");

    const kneeTracking = graph.nodes.find(
      (node) => node.id === "metric:kneeTracking"
    );
    expect(kneeTracking?.sourceIds).toEqual([
      "capture:landing-mechanics",
    ]);
    expect(kneeTracking?.metadata.resolvedPhaseContextIds).toEqual(
      expect.arrayContaining(["initial_contact", "peak_absorption"])
    );
    expect(kneeTracking?.metadata.chain).toBe("knee horizontal offset from ankle");
    expect(kneeTracking?.metadata.precisionCapability).toBe(
      "multi_planar_kinematics"
    );

    expect(
      graph.warnings.some((warning) =>
        warning.includes("softnessForceAbsorptionProxy claim guard")
      )
    ).toBe(true);

    const temporal = graph.nodes.find(
      (node) => node.id === "temporal:contactToPeakAbsorptionProxyMs"
    );
    expect(temporal?.sourceIds).toEqual([
      "phase:initial_contact",
      "phase:peak_absorption",
    ]);
    expect(graph.rootNodeIds).toContain(
      "temporal:contactToPeakAbsorptionProxyMs"
    );
  });

  it("flags missing phase context without fabricating metric provenance", () => {
    const graph = buildJointMapEvidenceGraph({
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      frames,
      phaseEvents: [phase("set", 0, 0)],
      metricObservations: [
        {
          metricId: "projectionAngle",
          score: 80,
          confidenceScore: 90,
        },
      ],
    });

    expect(
      graph.warnings.some((warning) =>
        warning.includes("projectionAngle is missing phase context")
      )
    ).toBe(true);

    const metric = graph.nodes.find(
      (node) => node.id === "metric:projectionAngle"
    );
    expect(metric?.sourceIds).toEqual(["capture:first-step-acceleration"]);
  });

  it("flags unregistered metrics and keeps them traceable to the capture", () => {
    const graph = buildJointMapEvidenceGraph({
      movementId: "sprint-mechanics",
      cameraAngle: "side",
      frames,
      phaseEvents: [],
      metricObservations: [
        {
          metricId: "futureMetric",
          score: 50,
          confidenceScore: 50,
        },
      ],
    });

    expect(graph.warnings).toContain(
      "Metric futureMetric has no joint-map evidence contract."
    );
    expect(
      graph.nodes.find((node) => node.id === "metric:futureMetric")?.sourceIds
    ).toEqual(["capture:sprint-mechanics"]);
  });
});
