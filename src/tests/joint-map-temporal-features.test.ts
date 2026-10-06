import { describe, expect, it } from "vitest";
import { deriveJointMapTemporalFeatures } from "@/modules/joint-map";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { JointMapPhaseEvent } from "@/modules/joint-map/types";

function frames(timestamps: number[]): LandmarkFrame[] {
  return timestamps.map((timestampMs, frameIndex) => ({
    frameIndex,
    timestampMs,
    landmarks: {},
  }));
}

function phase(
  phaseId: string,
  timestampMs: number,
  confidenceScore = 90
): JointMapPhaseEvent {
  return {
    phaseId,
    label: phaseId,
    frameIndex: Math.round(timestampMs / 50),
    timestampMs,
    confidenceScore,
    evidenceClass: "derived",
    proxy: true,
    method: "test",
    evidence: ["synthetic fixture"],
  };
}

describe("joint-map temporal features", () => {
  it("derives jump phase intervals without changing them into force-time claims", () => {
    const result = deriveJointMapTemporalFeatures({
      movementId: "basic-jump-takeoff",
      frames: frames([0, 50, 100, 150, 200, 250, 300, 350]),
      phaseEvents: [
        phase("countermovement", 50),
        phase("reversal", 150),
        phase("propulsion", 200),
        phase("takeoff", 300),
      ],
    });

    expect(result.quality).toBe("usable");
    expect(result.approximateSamplingHz).toBe(20);
    expect(result.medianFrameIntervalMs).toBe(50);
    expect(result.maxFrameGapMs).toBe(50);
    expect(result.timestampJitterRatio).toBe(0);
    expect(result.features).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "countermovementToReversalMs",
          valueMs: 100,
          proxy: true,
        }),
        expect.objectContaining({
          id: "propulsionToTakeoffProxyMs",
          valueMs: 100,
          proxy: true,
        }),
      ])
    );
    expect(result.notes.join(" ")).toContain(
      "not instrumented force/contact measurements"
    );
  });

  it("marks irregular sampling for review instead of overstating timing precision", () => {
    const result = deriveJointMapTemporalFeatures({
      movementId: "first-step-acceleration",
      frames: frames([0, 50, 100, 300, 350, 400]),
      phaseEvents: [
        phase("set", 0),
        phase("first_movement", 100),
        phase("launch", 300),
        phase("first_contact", 400),
      ],
    });

    expect(result.quality).toBe("review");
    expect(result.maxFrameGapMs).toBe(200);
    expect(result.features.every((feature) => feature.confidenceScore < 90)).toBe(
      true
    );
    expect(result.notes.join(" ")).toContain("Frame timing is irregular");
  });

  it("sets temporal confidence to zero when timestamp coverage is insufficient", () => {
    const result = deriveJointMapTemporalFeatures({
      movementId: "landing-mechanics",
      frames: frames([0, 20, 40, 60, 80]),
      phaseEvents: [
        phase("initial_contact", 20),
        phase("peak_absorption", 60),
        phase("stabilization", 80),
      ],
    });

    expect(result.quality).toBe("insufficient");
    expect(result.features.every((feature) => feature.confidenceScore === 0)).toBe(
      true
    );
  });

  it("derives landing stabilization intervals from phase proxies", () => {
    const result = deriveJointMapTemporalFeatures({
      movementId: "landing-mechanics",
      frames: frames([0, 50, 100, 150, 200, 250, 300]),
      phaseEvents: [
        phase("pre_contact", 0),
        phase("initial_contact", 50, 80),
        phase("peak_absorption", 150, 85),
        phase("stabilization", 300, 75),
      ],
    });

    expect(result.features).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "contactToPeakAbsorptionProxyMs",
          valueMs: 100,
          confidenceScore: 80,
        }),
        expect.objectContaining({
          id: "contactToStabilizationProxyMs",
          valueMs: 250,
          confidenceScore: 75,
        }),
      ])
    );
  });

  it("returns no temporal feature when required phase events are unresolved", () => {
    const result = deriveJointMapTemporalFeatures({
      movementId: "sprint-mechanics",
      frames: frames([0, 50, 100, 150, 200, 250]),
      phaseEvents: [phase("contact", 50)],
    });

    expect(result.quality).toBe("usable");
    expect(result.features).toHaveLength(0);
    expect(result.notes.join(" ")).toContain(
      "No declared phase interval could be resolved"
    );
  });
});
