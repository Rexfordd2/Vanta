import { describe, expect, it } from "vitest";
import { MovementScoringResultSchema } from "@/types/analysis";
import {
  BASIC_JUMP_TAKEOFF_CAMERA_ANGLES,
  BASIC_JUMP_TAKEOFF_CONFIG,
} from "@/modules/movements";
import { getMovementProfile, scoreRep } from "@/modules/scoring";
import { getScoringModel } from "@/modules/scoring-models";
import { getFaultsForMovement } from "@/modules/faults";
import { getCuesForFault } from "@/modules/cues";
import { mockAnalysisEngine } from "@/modules/analysis-adapters";

describe("basic jump takeoff domain config", () => {
  it("seeds the exact jump takeoff metric set and weights", () => {
    const profile = getMovementProfile("basic-jump-takeoff");

    expect(profile.metricDefinitions.map((metric) => metric.id)).toEqual([
      "loadingPosition",
      "armSwingTiming",
      "hipKneeAnkleSequencing",
      "forceDirection",
      "trunkPosition",
      "symmetryBalance",
      "takeoffCoordination",
      "landingPreparation",
    ]);
    expect(
      profile.metricDefinitions.map((metric) => Math.round(metric.weight * 100))
    ).toEqual([15, 10, 20, 15, 10, 10, 10, 10]);
    expect(profile.outputMetricIds).toEqual(["forceDirection"]);
  });

  it("publishes the jump goal, camera support, and default variant", () => {
    expect(BASIC_JUMP_TAKEOFF_CONFIG.goal).toContain(
      "force production mechanics and takeoff organization"
    );
    expect(BASIC_JUMP_TAKEOFF_CAMERA_ANGLES).toEqual([
      expect.objectContaining({ id: "side", support: "preferred" }),
      expect.objectContaining({ id: "front", support: "low-confidence" }),
    ]);
    expect(BASIC_JUMP_TAKEOFF_CONFIG.defaultVariant).toBe("standard");
    expect(BASIC_JUMP_TAKEOFF_CONFIG.variants).toEqual([
      expect.objectContaining({ id: "standard" }),
    ]);
  });

  it("registers the seeded jump scoring model", () => {
    const model = getScoringModel("basic-jump-takeoff");

    expect(model.id).toBe("bjt-v2");
    expect(model.version).toBe("2.0.0");
    expect(model.trialPassThreshold).toBe(70);
  });

  it("registers the requested jump fault and cue libraries", () => {
    const faults = getFaultsForMovement("basic-jump-takeoff");
    const faultIds = faults.map((fault) => fault.id);

    expect(faultIds).toEqual([
      "shallow_or_chaotic_load",
      "passive_or_late_arm_swing",
      "poor_triple_extension",
      "collapsing_chest_or_trunk",
      "asymmetrical_push",
      "knees_caving_on_load",
      "drifting_directionally_on_takeoff",
      "low_takeoff_intent",
      "disconnected_takeoff_timing",
      "poor_landing_prep",
    ]);
    expect(
      faults.every(
        (fault) =>
          Boolean(fault.athleteExplanation) &&
          Boolean(fault.coachExplanation) &&
          (fault.linkedMetrics?.length ?? 0) > 0
      )
    ).toBe(true);

    const cueIds = BASIC_JUMP_TAKEOFF_CONFIG.cues.map((cue) => cue.id);
    expect(cueIds).toEqual([
      "load_with_tension",
      "sweep_then_punch",
      "extend_hips_knees_ankles",
      "stay_tall_through_takeoff",
      "push_even_off_both_sides",
      "own_the_load",
      "leave_the_floor_straight",
      "drive_through_the_floor",
      "jump_clean_not_sloppy",
      "prepare_to_land",
    ]);
    expect(getCuesForFault("basic-jump-takeoff", "poor_triple_extension")).toEqual([
      expect.objectContaining({ id: "extend_hips_knees_ankles", priority: 1 }),
    ]);
    expect(
      BASIC_JUMP_TAKEOFF_CONFIG.cues.every(
        (cue) => cue.shortCue.length > 0 && cue.detailedCue.length > 0
      )
    ).toBe(true);
  });
});

describe("basic jump takeoff scoring", () => {
  it("honors the jump metric weighting contract", () => {
    const result = scoreRep({
      repId: "bjt-weighting-rep",
      movementId: "basic-jump-takeoff",
      provider: "test",
      adapterId: "test-adapter",
      confidenceScore: 88,
      metricInputs: [
        { metricId: "loadingPosition", score: 80 },
        { metricId: "armSwingTiming", score: 80 },
        { metricId: "hipKneeAnkleSequencing", score: 80 },
        { metricId: "forceDirection", score: 50 },
        { metricId: "trunkPosition", score: 80 },
        { metricId: "symmetryBalance", score: 80 },
        { metricId: "takeoffCoordination", score: 80 },
        { metricId: "landingPreparation", score: 80 },
      ],
    });

    expect(result.qualityScore).toBe(80);
    expect(result.outputScore).toBe(50);
    expect(result.totalScore).toBe(76);
  });

  it("selects the highest-priority jump fault and matching cue", () => {
    const result = scoreRep({
      repId: "bjt-fault-selection-rep",
      movementId: "basic-jump-takeoff",
      provider: "test",
      adapterId: "test-adapter",
      confidenceScore: 90,
      detectedFaultIds: ["low_takeoff_intent", "poor_triple_extension"],
      metricInputs: [
        { metricId: "loadingPosition", score: 74 },
        { metricId: "armSwingTiming", score: 70 },
        { metricId: "hipKneeAnkleSequencing", score: 35 },
        { metricId: "forceDirection", score: 42 },
        { metricId: "trunkPosition", score: 76 },
        { metricId: "symmetryBalance", score: 72 },
        { metricId: "takeoffCoordination", score: 68 },
        { metricId: "landingPreparation", score: 70 },
      ],
    });

    expect(result.primaryFault?.faultId).toBe("poor_triple_extension");
    expect(result.primaryCue?.cueId).toBe("extend_hips_knees_ankles");
    expect(result.primaryCue?.faultId).toBe(result.primaryFault?.faultId);
  });
});

describe("basic jump takeoff mock scoring", () => {
  it("returns a valid jump takeoff analysis result with shared cue output", async () => {
    const result = await mockAnalysisEngine.analyze({
      repId: "bjt-side-demo-001",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      rawPayload: { jumpVariant: "standard" },
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.metricScores).toHaveLength(8);
    expect(result.primaryCue).not.toBeNull();
    expect(result.primaryFault).not.toBeNull();
    expect(result.primaryCue?.faultId).toBe(result.primaryFault?.faultId);
    expect(result.notes.join(" ")).toContain("Mock pattern:");
  });

  it("keeps front-angle jump analysis valid with lower confidence than side view", async () => {
    const sideResult = await mockAnalysisEngine.analyze({
      repId: "bjt-angle-check-001",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
    });
    const frontResult = await mockAnalysisEngine.analyze({
      repId: "bjt-angle-check-001",
      movementId: "basic-jump-takeoff",
      cameraAngle: "front",
    });

    expect(() => MovementScoringResultSchema.parse(frontResult)).not.toThrow();
    expect(frontResult.confidenceScore).toBeLessThan(sideResult.confidenceScore);
    expect(frontResult.notes.join(" ")).toContain("symmetry is clearly visible");
  });
});
