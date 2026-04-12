import { describe, expect, it } from "vitest";
import { MovementScoringResultSchema } from "@/types/analysis";
import {
  FIRST_STEP_ACCELERATION_CAMERA_ANGLES,
  FIRST_STEP_ACCELERATION_CONFIG,
} from "@/modules/movements";
import { getMovementProfile } from "@/modules/movement-profiles";
import { getScoringModel } from "@/modules/scoring-models";
import { getFaultsForMovement } from "@/modules/faults";
import { getCuesForFault } from "@/modules/cues";
import { mockAnalysisEngine } from "@/modules/analysis-adapters";

describe("first-step acceleration domain config", () => {
  it("seeds the exact first-step metric set and weights", () => {
    const profile = getMovementProfile("first-step-acceleration");

    expect(profile.metricDefinitions.map((metric) => metric.id)).toEqual([
      "projectionAngle",
      "frontShinAngle",
      "rearLegTripleExtension",
      "firstStepPlacement",
      "armActionTiming",
      "headTorsoPelvisAlignment",
      "wastedMotionPenalty",
      "launchEfficiency",
    ]);
    expect(
      profile.metricDefinitions.map((metric) => Math.round(metric.weight * 100))
    ).toEqual([20, 15, 15, 10, 10, 10, 10, 10]);
    expect(profile.outputMetricIds).toEqual(["projectionAngle", "launchEfficiency"]);
  });

  it("publishes the first-step goal and camera support config", () => {
    expect(FIRST_STEP_ACCELERATION_CONFIG.goal).toContain("horizontal projection");
    expect(FIRST_STEP_ACCELERATION_CAMERA_ANGLES).toEqual([
      expect.objectContaining({ id: "side", support: "preferred" }),
      expect.objectContaining({ id: "rear_45", support: "fallback" }),
      expect.objectContaining({ id: "front", support: "low-confidence" }),
    ]);
  });

  it("registers the seeded scoring model", () => {
    const model = getScoringModel("first-step-acceleration");

    expect(model.id).toBe("fsa-v2");
    expect(model.version).toBe("2.0.0");
    expect(model.trialPassThreshold).toBe(74);
  });

  it("registers the requested fault and cue libraries", () => {
    const faults = getFaultsForMovement("first-step-acceleration");
    const faultIds = faults.map((fault) => fault.id);

    expect(faultIds).toEqual([
      "standing_tall_early",
      "vertical_push_bias",
      "front_shin_too_vertical",
      "incomplete_rear_extension",
      "overreaching_first_step",
      "choppy_first_step",
      "passive_arm_action",
      "arm_leg_timing_off",
      "broken_posture_line",
      "false_step",
      "rock_back_before_launch",
      "low_launch_displacement",
      "collapsed_torso",
      "overextended_spine",
      "hesitant_start",
    ]);

    const cueIds = FIRST_STEP_ACCELERATION_CONFIG.cues.map((cue) => cue.id);
    expect(cueIds).toEqual([
      "stay_low_drive_out",
      "push_out_not_up",
      "match_shin_to_direction",
      "finish_the_push",
      "drive_through_ground",
      "step_down_and_back",
      "attack_not_reach",
      "push_then_step",
      "cover_ground_clean",
      "violent_arm_strike",
      "rip_elbow_back",
      "sync_arms_with_push",
      "keep_one_line",
      "eyes_down_body_long",
      "clean_first_move",
      "go_on_first_intent",
      "move_forward_first",
      "punch_the_ground",
      "brace_and_drive",
      "stack_and_push",
      "commit_to_the_first_step",
    ]);
    expect(getCuesForFault("first-step-acceleration", "overreaching_first_step")).toEqual([
      expect.objectContaining({ id: "step_down_and_back", priority: 1 }),
      expect.objectContaining({ id: "attack_not_reach", priority: 2 }),
    ]);
    expect(
      FIRST_STEP_ACCELERATION_CONFIG.cues.every(
        (cue) => cue.shortCue.length > 0 && cue.detailedCue.length > 0
      )
    ).toBe(true);
  });
});

describe("first-step acceleration mock scoring", () => {
  it("returns a valid analysis result with fault-linked primary cue", async () => {
    const result = await mockAnalysisEngine.analyze({
      repId: "fsa-side-demo-001",
      movementId: "first-step-acceleration",
      cameraAngle: "side",
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.metricScores).toHaveLength(8);
    expect(result.primaryCue).not.toBeNull();
    expect(result.primaryFault).not.toBeNull();
    expect(result.primaryCue?.faultId).toBe(result.primaryFault?.faultId);
  });

  it("drops front-angle first-step analysis to low confidence review", async () => {
    const result = await mockAnalysisEngine.analyze({
      repId: "fsa-front-demo-001",
      movementId: "first-step-acceleration",
      cameraAngle: "front",
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.confidenceRating.level).toBe("low");
    expect(result.nextAction).toBe("review");
    expect(result.publishedToAthlete).toBe(false);
    expect(result.notes.join(" ")).toContain("Front angle");
  });
});
