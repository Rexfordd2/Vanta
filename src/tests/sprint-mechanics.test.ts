import { describe, expect, it } from "vitest";
import { MovementScoringResultSchema } from "@/types/analysis";
import {
  SPRINT_MECHANICS_CAMERA_ANGLES,
  SPRINT_MECHANICS_CONFIG,
} from "@/modules/movements";
import { getMovementProfile, scoreRep } from "@/modules/scoring";
import { getScoringModel } from "@/modules/scoring-models";
import { getFaultsForMovement } from "@/modules/faults";
import { getCuesForFault } from "@/modules/cues";
import { mockAnalysisEngine } from "@/modules/analysis-adapters";

describe("sprint mechanics domain config", () => {
  it("seeds the exact sprint metric set and weights", () => {
    const profile = getMovementProfile("sprint-mechanics");

    expect(profile.metricDefinitions.map((metric) => metric.id)).toEqual([
      "postureAndProjection",
      "shinAnglesAndStrikePattern",
      "frontsideMechanics",
      "backsideRecoveryEfficiency",
      "armActionRhythm",
      "pelvisTrunkStability",
      "strideTimingRhythm",
      "contactEfficiencyProxy",
    ]);
    expect(
      profile.metricDefinitions.map((metric) => Math.round(metric.weight * 100))
    ).toEqual([15, 15, 15, 10, 10, 10, 15, 10]);
    expect(profile.outputMetricIds).toEqual(["contactEfficiencyProxy"]);
  });

  it("publishes the sprint goal and camera support config", () => {
    expect(SPRINT_MECHANICS_CONFIG.goal).toContain("posture, rhythm, force application");
    expect(SPRINT_MECHANICS_CAMERA_ANGLES).toEqual([
      expect.objectContaining({ id: "side", support: "preferred" }),
      expect.objectContaining({ id: "rear_45", support: "fallback" }),
      expect.objectContaining({ id: "front", support: "low-confidence" }),
    ]);
  });

  it("registers the seeded sprint scoring model", () => {
    const model = getScoringModel("sprint-mechanics");

    expect(model.id).toBe("sm-v2");
    expect(model.version).toBe("2.0.0");
    expect(model.trialPassThreshold).toBe(72);
  });

  it("registers the requested sprint fault and cue libraries", () => {
    const faults = getFaultsForMovement("sprint-mechanics");
    const faultIds = faults.map((fault) => fault.id);

    expect(faultIds).toEqual([
      "overstriding",
      "low_frontside_mechanics",
      "excessive_backside_cycling",
      "poor_shin_direction",
      "arm_crossover_or_poor_arm_rhythm",
      "torso_rotation_or_instability",
      "collapsing_hips_or_pelvis_drop",
      "inconsistent_stride_rhythm",
      "reaching_for_ground",
      "weak_force_direction",
    ]);
    expect(
      faults.every(
        (fault) =>
          Boolean(fault.athleteExplanation) &&
          Boolean(fault.coachExplanation) &&
          (fault.linkedMetrics?.length ?? 0) > 0
      )
    ).toBe(true);

    const cueIds = SPRINT_MECHANICS_CONFIG.cues.map((cue) => cue.id);
    expect(cueIds).toEqual([
      "strike_under_hips",
      "step_over_drive_down",
      "recover_forward_not_behind",
      "point_shin_where_you_push",
      "fast_hands_relaxed_shoulders",
      "stay_stable_through_trunk",
      "keep_hips_tall",
      "smooth_rhythm_not_reach",
      "punch_down_not_reach",
      "run_through_the_ground",
    ]);
    expect(getCuesForFault("sprint-mechanics", "overstriding")).toEqual([
      expect.objectContaining({ id: "strike_under_hips", priority: 1 }),
    ]);
    expect(
      SPRINT_MECHANICS_CONFIG.cues.every(
        (cue) => cue.shortCue.length > 0 && cue.detailedCue.length > 0
      )
    ).toBe(true);
  });
});

describe("sprint mechanics scoring", () => {
  it("honors the sprint metric weighting contract", () => {
    const result = scoreRep({
      repId: "sm-weighting-rep",
      movementId: "sprint-mechanics",
      provider: "test",
      adapterId: "test-adapter",
      confidenceScore: 88,
      metricInputs: [
        { metricId: "postureAndProjection", score: 80 },
        { metricId: "shinAnglesAndStrikePattern", score: 80 },
        { metricId: "frontsideMechanics", score: 80 },
        { metricId: "backsideRecoveryEfficiency", score: 80 },
        { metricId: "armActionRhythm", score: 80 },
        { metricId: "pelvisTrunkStability", score: 80 },
        { metricId: "strideTimingRhythm", score: 80 },
        { metricId: "contactEfficiencyProxy", score: 50 },
      ],
    });

    expect(result.qualityScore).toBe(80);
    expect(result.outputScore).toBe(50);
    expect(result.totalScore).toBe(77);
  });

  it("selects the highest-impact primary sprint fault and matching cue", () => {
    const result = scoreRep({
      repId: "sm-fault-selection-rep",
      movementId: "sprint-mechanics",
      provider: "test",
      adapterId: "test-adapter",
      confidenceScore: 90,
      detectedFaultIds: ["overstriding", "collapsing_hips_or_pelvis_drop"],
      metricInputs: [
        { metricId: "postureAndProjection", score: 72 },
        { metricId: "shinAnglesAndStrikePattern", score: 40 },
        { metricId: "frontsideMechanics", score: 78 },
        { metricId: "backsideRecoveryEfficiency", score: 74 },
        { metricId: "armActionRhythm", score: 76 },
        { metricId: "pelvisTrunkStability", score: 35 },
        { metricId: "strideTimingRhythm", score: 70 },
        { metricId: "contactEfficiencyProxy", score: 68 },
      ],
    });

    expect(result.primaryFault?.faultId).toBe("collapsing_hips_or_pelvis_drop");
    expect(result.primaryCue?.cueId).toBe("keep_hips_tall");
    expect(result.primaryCue?.faultId).toBe(result.primaryFault?.faultId);
  });
});

describe("sprint mechanics mock scoring", () => {
  it("generates a valid sprint analysis result in demo mode", async () => {
    const result = await mockAnalysisEngine.analyze({
      repId: "sm-demo-beta-001",
      movementId: "sprint-mechanics",
      cameraAngle: "side",
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.metricScores).toHaveLength(8);
    expect(result.notes.join(" ")).toContain("Mock pattern:");
  });

  it("keeps rear-45 sprint analysis valid with lower confidence than side view", async () => {
    const sideResult = await mockAnalysisEngine.analyze({
      repId: "sm-angle-check-001",
      movementId: "sprint-mechanics",
      cameraAngle: "side",
    });
    const rearResult = await mockAnalysisEngine.analyze({
      repId: "sm-angle-check-001",
      movementId: "sprint-mechanics",
      cameraAngle: "rear_45",
    });

    expect(() => MovementScoringResultSchema.parse(rearResult)).not.toThrow();
    expect(rearResult.confidenceScore).toBeLessThan(sideResult.confidenceScore);
  });
});
