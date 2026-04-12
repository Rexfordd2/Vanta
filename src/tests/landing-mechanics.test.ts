import { describe, expect, it } from "vitest";
import { MovementScoringResultSchema } from "@/types/analysis";
import {
  LANDING_MECHANICS_CAMERA_ANGLES,
  LANDING_MECHANICS_CONFIG,
} from "@/modules/movements";
import { getMovementProfile, scoreRep } from "@/modules/scoring";
import { getScoringModel } from "@/modules/scoring-models";
import { getFaultsForMovement } from "@/modules/faults";
import { getCuesForFault } from "@/modules/cues";
import { mockAnalysisEngine } from "@/modules/analysis-adapters";

describe("landing mechanics domain config", () => {
  it("seeds the exact landing metric set and weights", () => {
    const profile = getMovementProfile("landing-mechanics");

    expect(profile.metricDefinitions.map((metric) => metric.id)).toEqual([
      "footContactPosition",
      "kneeTracking",
      "hipControl",
      "trunkControl",
      "pelvicStability",
      "symmetry",
      "softnessForceAbsorptionProxy",
      "recoveryBalance",
    ]);
    expect(
      profile.metricDefinitions.map((metric) => Math.round(metric.weight * 100))
    ).toEqual([10, 20, 15, 15, 10, 10, 10, 10]);
    expect(profile.outputMetricIds).toEqual(["softnessForceAbsorptionProxy"]);
  });

  it("publishes the landing goal and camera support config", () => {
    expect(LANDING_MECHANICS_CONFIG.goal).toContain(
      "absorbs force and maintains stable positions on landing"
    );
    expect(LANDING_MECHANICS_CAMERA_ANGLES).toEqual([
      expect.objectContaining({
        id: "front_45",
        scoringSupport: "full",
      }),
      expect.objectContaining({
        id: "side",
        scoringSupport: "full",
      }),
      expect.objectContaining({
        id: "front",
        support: "low-confidence",
        scoringSupport: "limited",
      }),
    ]);
  });

  it("registers the quality-dominant landing scoring model", () => {
    const model = getScoringModel("landing-mechanics");

    expect(model.id).toBe("lm-v2");
    expect(model.version).toBe("2.0.0");
    expect(model.qualityWeight).toBe(0.95);
    expect(model.outputWeight).toBe(0.05);
    expect(model.trialPassThreshold).toBe(72);
  });

  it("registers the requested landing fault and cue libraries", () => {
    const faults = getFaultsForMovement("landing-mechanics");
    const faultIds = faults.map((fault) => fault.id);

    expect(faultIds).toEqual([
      "knees_caving_on_landing",
      "stiff_loud_landing",
      "trunk_collapse_forward",
      "pelvic_drop_or_shift",
      "asymmetrical_loading",
      "poor_foot_contact_position",
      "loss_of_balance_on_recovery",
      "poor_force_absorption",
      "unstable_hip_control",
      "rushed_or_uncontrolled_recovery",
    ]);
    expect(
      faults.every(
        (fault) =>
          Boolean(fault.athleteExplanation) &&
          Boolean(fault.coachExplanation) &&
          (fault.linkedMetrics?.length ?? 0) > 0
      )
    ).toBe(true);

    const cueIds = LANDING_MECHANICS_CONFIG.cues.map((cue) => cue.id);
    expect(cueIds).toEqual([
      "knees_over_toes",
      "land_soft",
      "chest_quiet",
      "hips_level_and_centered",
      "load_evenly",
      "find_the_floor_under_you",
      "own_the_stick",
      "absorb_then_hold",
      "hips_back_absorb",
      "control_the_recovery",
    ]);
    expect(getCuesForFault("landing-mechanics", "poor_force_absorption")).toEqual([
      expect.objectContaining({ id: "absorb_then_hold", priority: 1 }),
    ]);
    expect(
      LANDING_MECHANICS_CONFIG.cues.every(
        (cue) => cue.shortCue.length > 0 && cue.detailedCue.length > 0
      )
    ).toBe(true);
  });
});

describe("landing mechanics scoring", () => {
  it("honors the quality-dominant landing weighting contract", () => {
    const result = scoreRep({
      repId: "lm-weighting-rep",
      movementId: "landing-mechanics",
      provider: "test",
      adapterId: "test-adapter",
      confidenceScore: 88,
      metricInputs: [
        { metricId: "footContactPosition", score: 80 },
        { metricId: "kneeTracking", score: 80 },
        { metricId: "hipControl", score: 80 },
        { metricId: "trunkControl", score: 80 },
        { metricId: "pelvicStability", score: 80 },
        { metricId: "symmetry", score: 80 },
        { metricId: "softnessForceAbsorptionProxy", score: 40 },
        { metricId: "recoveryBalance", score: 80 },
      ],
    });

    expect(result.qualityScore).toBe(80);
    expect(result.outputScore).toBe(40);
    expect(result.totalScore).toBe(78);
  });

  it("selects the highest-impact landing fault and matching cue", () => {
    const result = scoreRep({
      repId: "lm-fault-selection-rep",
      movementId: "landing-mechanics",
      provider: "test",
      adapterId: "test-adapter",
      confidenceScore: 90,
      detectedFaultIds: ["stiff_loud_landing", "poor_force_absorption"],
      metricInputs: [
        { metricId: "footContactPosition", score: 74 },
        { metricId: "kneeTracking", score: 76 },
        { metricId: "hipControl", score: 62 },
        { metricId: "trunkControl", score: 68 },
        { metricId: "pelvicStability", score: 72 },
        { metricId: "symmetry", score: 70 },
        { metricId: "softnessForceAbsorptionProxy", score: 30 },
        { metricId: "recoveryBalance", score: 66 },
      ],
    });

    expect(result.primaryFault?.faultId).toBe("poor_force_absorption");
    expect(result.primaryCue?.cueId).toBe("absorb_then_hold");
    expect(result.primaryCue?.faultId).toBe(result.primaryFault?.faultId);
  });
});

describe("landing mechanics mock scoring", () => {
  it("returns a valid landing analysis result with shared fault and cue output", async () => {
    const result = await mockAnalysisEngine.analyze({
      repId: "lm-front45-demo-001",
      movementId: "landing-mechanics",
      cameraAngle: "front_45",
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.metricScores).toHaveLength(8);
    expect(result.primaryCue).not.toBeNull();
    expect(result.primaryFault).not.toBeNull();
    expect(result.primaryCue?.faultId).toBe(result.primaryFault?.faultId);
    expect(result.notes.join(" ")).toContain("Mock pattern:");
  });

  it("keeps front-angle landing analysis valid with lower confidence than front-45", async () => {
    const front45Result = await mockAnalysisEngine.analyze({
      repId: "lm-angle-check-001",
      movementId: "landing-mechanics",
      cameraAngle: "front_45",
    });
    const frontResult = await mockAnalysisEngine.analyze({
      repId: "lm-angle-check-001",
      movementId: "landing-mechanics",
      cameraAngle: "front",
    });

    expect(() => MovementScoringResultSchema.parse(frontResult)).not.toThrow();
    expect(frontResult.confidenceScore).toBeLessThan(front45Result.confidenceScore);
    expect(frontResult.notes.join(" ")).toContain("lower-body tracking is clear");
  });
});
