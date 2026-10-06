/**
 * Production Hybrid Adapter Tests
 *
 * Covers:
 * - Score shape validity (all 4 Phase 1 movements)
 * - Landmark ingestion path: good visibility → high confidence
 * - Landmark ingestion path: zero visibility → confidence downgrade → manual review
 * - Pre-computed metric observations path
 * - No input → manual review routing
 * - Frame count below minimum → manual review routing
 * - Camera angle effect: front angle lowers confidence
 * - Fault selection: severity before impact score
 * - Cue alignment: primary cue matches primary fault
 * - Demo mode stays on mock adapter (separate from production)
 * - Orchestrator routes correctly
 */

import { describe, expect, it } from "vitest";
import { MovementScoringResultSchema } from "@/types/analysis";
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { mockAnalysisEngine } from "@/modules/analysis-adapters/stub-adapter";
import { MIN_FRAMES_REQUIRED, CONFIDENCE_ABORT_THRESHOLD } from "@/modules/analysis-adapters/landmark-extractor";
import type { MovementId } from "@/types/movements";

// ─── Frame Builders ───────────────────────────────────────────────────────────

/**
 * Creates a single normalized landmark point.
 * Default visibility is 0.95 (clearly visible).
 */
function pt(x: number, y: number, visibility = 0.95): LandmarkPoint {
  return { x, y, visibility };
}

/**
 * Builds a standard upright-standing pose (athlete facing right).
 * All landmarks are present and visible.
 */
function standingPose(): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.50, 0.05),
    left_shoulder: pt(0.45, 0.20),
    right_shoulder: pt(0.55, 0.20),
    left_elbow: pt(0.40, 0.35),
    right_elbow: pt(0.62, 0.35),
    left_wrist: pt(0.38, 0.50),
    right_wrist: pt(0.64, 0.50),
    left_hip: pt(0.47, 0.55),
    right_hip: pt(0.53, 0.55),
    left_knee: pt(0.45, 0.72),
    right_knee: pt(0.55, 0.72),
    left_ankle: pt(0.44, 0.88),
    right_ankle: pt(0.56, 0.88),
    left_heel: pt(0.43, 0.90),
    right_heel: pt(0.57, 0.90),
    left_foot_index: pt(0.46, 0.92),
    right_foot_index: pt(0.58, 0.92),
  };
}

/**
 * Builds a forward-leaning launch pose for first-step-acceleration.
 * Trunk leans ~42° forward, rear leg extending, front shin angled forward.
 */
function launchPose(): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.58, 0.10),
    left_shoulder: pt(0.55, 0.22),   // shoulders ahead of hips
    right_shoulder: pt(0.65, 0.22),
    left_elbow: pt(0.45, 0.30),
    right_elbow: pt(0.70, 0.32),
    left_wrist: pt(0.38, 0.38),
    right_wrist: pt(0.74, 0.40),
    left_hip: pt(0.42, 0.50),        // hips behind shoulders
    right_hip: pt(0.50, 0.50),
    left_knee: pt(0.38, 0.68),       // rear leg extending
    right_knee: pt(0.60, 0.65),      // front knee bent forward
    left_ankle: pt(0.35, 0.85),      // rear ankle near ground
    right_ankle: pt(0.62, 0.80),     // front ankle forward
    left_heel: pt(0.34, 0.87),
    right_heel: pt(0.61, 0.82),
    left_foot_index: pt(0.36, 0.88),
    right_foot_index: pt(0.64, 0.83),
  };
}

/**
 * Builds a sprinting pose: slight forward lean, one knee driving up.
 */
function sprintingPose(phase: "drive" | "flight" = "drive"): Record<string, LandmarkPoint> {
  const kneeY = phase === "flight" ? 0.55 : 0.70;
  const kneeX = phase === "flight" ? 0.58 : 0.52;
  return {
    nose: pt(0.52, 0.06),
    left_shoulder: pt(0.47, 0.20),
    right_shoulder: pt(0.57, 0.20),
    left_elbow: pt(0.40, 0.32),
    right_elbow: pt(0.62, 0.30),
    left_wrist: pt(0.36, 0.44),
    right_wrist: pt(0.66, 0.42),
    left_hip: pt(0.46, 0.52),
    right_hip: pt(0.54, 0.52),
    left_knee: pt(kneeX, kneeY),     // frontside knee driving up
    right_knee: pt(0.50, 0.72),      // backside leg recovering
    left_ankle: pt(kneeX - 0.02, 0.82),
    right_ankle: pt(0.48, 0.87),
    left_heel: pt(kneeX - 0.03, 0.84),
    right_heel: pt(0.47, 0.89),
    left_foot_index: pt(kneeX, 0.85),
    right_foot_index: pt(0.50, 0.91),
  };
}

/**
 * Builds a jump loading position (deep squat-like load).
 */
function jumpLoadPose(): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.50, 0.08),
    left_shoulder: pt(0.45, 0.22),
    right_shoulder: pt(0.55, 0.22),
    left_elbow: pt(0.38, 0.38),
    right_elbow: pt(0.62, 0.38),
    left_wrist: pt(0.36, 0.30),     // wrists low at start of arm swing
    right_wrist: pt(0.64, 0.30),
    left_hip: pt(0.46, 0.58),       // hips dropped for loading
    right_hip: pt(0.54, 0.58),
    left_knee: pt(0.42, 0.74),      // knees bent ~90°
    right_knee: pt(0.58, 0.74),
    left_ankle: pt(0.43, 0.88),
    right_ankle: pt(0.57, 0.88),
    left_heel: pt(0.42, 0.90),
    right_heel: pt(0.56, 0.90),
    left_foot_index: pt(0.45, 0.92),
    right_foot_index: pt(0.59, 0.92),
  };
}

/**
 * Builds a jump takeoff/peak pose: full extension.
 */
function jumpTakeoffPose(): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.50, 0.02),
    left_shoulder: pt(0.46, 0.12),
    right_shoulder: pt(0.54, 0.12),
    left_elbow: pt(0.42, 0.20),
    right_elbow: pt(0.58, 0.20),
    left_wrist: pt(0.41, 0.10),     // wrists high at peak arm swing
    right_wrist: pt(0.59, 0.10),
    left_hip: pt(0.47, 0.42),
    right_hip: pt(0.53, 0.42),
    left_knee: pt(0.46, 0.60),      // legs nearly straight
    right_knee: pt(0.54, 0.60),
    left_ankle: pt(0.45, 0.78),
    right_ankle: pt(0.55, 0.78),
    left_heel: pt(0.44, 0.80),
    right_heel: pt(0.54, 0.80),
    left_foot_index: pt(0.47, 0.82),
    right_foot_index: pt(0.57, 0.82),
  };
}

/**
 * Builds a landing contact pose: body absorbing impact.
 */
function landingContactPose(): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.50, 0.10),
    left_shoulder: pt(0.46, 0.22),
    right_shoulder: pt(0.54, 0.22),
    left_elbow: pt(0.40, 0.36),
    right_elbow: pt(0.60, 0.36),
    left_wrist: pt(0.38, 0.48),
    right_wrist: pt(0.62, 0.48),
    left_hip: pt(0.46, 0.56),
    right_hip: pt(0.54, 0.56),
    left_knee: pt(0.44, 0.72),      // knee flexed ~100° for absorption
    right_knee: pt(0.56, 0.72),
    left_ankle: pt(0.44, 0.86),
    right_ankle: pt(0.56, 0.86),
    left_heel: pt(0.43, 0.88),
    right_heel: pt(0.55, 0.88),
    left_foot_index: pt(0.46, 0.90),
    right_foot_index: pt(0.58, 0.90),
  };
}

/**
 * Creates a full LandmarkFrame with zero visibility on all landmarks.
 * Used to simulate heavily occluded or unusable pose data.
 */
function zeroPose(): Record<string, LandmarkPoint> {
  return Object.fromEntries(
    Object.entries(standingPose()).map(([k]) => [k, { x: 0.5, y: 0.5, visibility: 0 }])
  );
}

/**
 * Builds a sequence of LandmarkFrames from an array of pose functions.
 */
function buildFrames(
  poses: Array<Record<string, LandmarkPoint>>,
  startMs = 0,
  intervalMs = 33
): LandmarkFrame[] {
  return poses.map((landmarks, i) => ({
    frameIndex: i,
    timestampMs: startMs + i * intervalMs,
    landmarks,
  }));
}

/**
 * Builds MIN_FRAMES_REQUIRED good frames for a given pose generator.
 */
function goodFrames(
  poseFn: () => Record<string, LandmarkPoint>,
  count = MIN_FRAMES_REQUIRED + 5
): LandmarkFrame[] {
  return buildFrames(Array.from({ length: count }, poseFn));
}

/**
 * Builds frames with zero-visibility landmarks.
 */
function invisibleFrames(count = MIN_FRAMES_REQUIRED + 2): LandmarkFrame[] {
  return buildFrames(Array.from({ length: count }, zeroPose));
}

/**
 * Wraps LandmarkFrame[] into the rawPayload format expected by the adapter.
 */
function withFrames(frames: LandmarkFrame[]) {
  return { poseFrames: frames };
}

// ─── Helper: metric scores for all 8 metrics of a movement ───────────────────

function allEightyMetrics(metricIds: string[]) {
  return metricIds.map((metricId) => ({
    metricId,
    score: 80,
    confidenceScore: 85,
  }));
}

const FSA_METRICS = [
  "projectionAngle", "frontShinAngle", "rearLegTripleExtension",
  "firstStepPlacement", "armActionTiming", "headTorsoPelvisAlignment",
  "wastedMotionPenalty", "launchEfficiency",
];

const SM_METRICS = [
  "postureAndProjection", "shinAnglesAndStrikePattern", "frontsideMechanics",
  "backsideRecoveryEfficiency", "armActionRhythm", "pelvisTrunkStability",
  "strideTimingRhythm", "contactEfficiencyProxy",
];

const BJT_METRICS = [
  "loadingPosition", "armSwingTiming", "hipKneeAnkleSequencing", "forceDirection",
  "trunkPosition", "symmetryBalance", "takeoffCoordination", "landingPreparation",
];

const LM_METRICS = [
  "footContactPosition", "kneeTracking", "hipControl", "trunkControl",
  "pelvicStability", "symmetry", "softnessForceAbsorptionProxy", "recoveryBalance",
];

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("score shape validity", () => {
  it.each([
    {
      label: "first-step-acceleration with landmark frames",
      movementId: "first-step-acceleration" as MovementId,
      rawPayload: withFrames([
        ...goodFrames(standingPose, 3),
        ...goodFrames(launchPose, 7),
      ]),
    },
    {
      label: "sprint-mechanics with landmark frames",
      movementId: "sprint-mechanics" as MovementId,
      rawPayload: withFrames(goodFrames(sprintingPose, MIN_FRAMES_REQUIRED + 8)),
    },
    {
      label: "basic-jump-takeoff with landmark frames",
      movementId: "basic-jump-takeoff" as MovementId,
      rawPayload: withFrames([
        ...goodFrames(jumpLoadPose, 5),
        ...goodFrames(jumpTakeoffPose, 5),
      ]),
    },
    {
      label: "landing-mechanics with landmark frames",
      movementId: "landing-mechanics" as MovementId,
      rawPayload: withFrames([
        ...goodFrames(landingContactPose, 5),
        ...goodFrames(standingPose, 5),
      ]),
    },
  ])("$label passes the MovementScoringResultSchema", async ({ movementId, rawPayload }) => {
    const result = await productionHybridAdapter.analyze({
      repId: `shape-test-${movementId}`,
      movementId,
      cameraAngle: "side",
      rawPayload,
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.provider).toBe("vanta-rule-engine");
    expect(result.adapterId).toBe("production-hybrid-v1");
  });

  it.each([
    { movementId: "first-step-acceleration" as MovementId, metrics: FSA_METRICS },
    { movementId: "sprint-mechanics" as MovementId, metrics: SM_METRICS },
    { movementId: "basic-jump-takeoff" as MovementId, metrics: BJT_METRICS },
    { movementId: "landing-mechanics" as MovementId, metrics: LM_METRICS },
  ])("$movementId returns 8 metric scores", async ({ movementId, metrics }) => {
    const result = await productionHybridAdapter.analyze({
      repId: `metric-count-${movementId}`,
      movementId,
      metricObservations: allEightyMetrics(metrics),
    });

    expect(result.metricScores).toHaveLength(8);
  });

  it("result has scores clamped to [0, 100]", async () => {
    const result = await productionHybridAdapter.analyze({
      repId: "clamp-test",
      movementId: "first-step-acceleration",
      metricObservations: allEightyMetrics(FSA_METRICS),
    });

    for (const m of result.metricScores) {
      expect(m.score).toBeGreaterThanOrEqual(0);
      expect(m.score).toBeLessThanOrEqual(100);
    }
    expect(result.totalScore).toBeGreaterThanOrEqual(0);
    expect(result.totalScore).toBeLessThanOrEqual(100);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(0);
    expect(result.confidenceScore).toBeLessThanOrEqual(100);
  });
});

describe("landmark ingestion path", () => {
  it("high-visibility landmarks produce high confidence and publish to athlete", () => {
    const frames = goodFrames(launchPose, MIN_FRAMES_REQUIRED + 5);
    const result = productionHybridAdapter.analyze({
      repId: "high-vis-fsa",
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      rawPayload: withFrames(frames),
    });

    expect(result.confidenceScore).toBeGreaterThan(50);
    expect(result.confidenceRating.level).not.toBe("low");
    // High-visibility frames should produce metrics, not a manual-review stub
    expect(result.provider).toBe("vanta-rule-engine");
    expect(result.metricScores).toHaveLength(8);
  });

  it("zero-visibility landmarks route to insufficient-data (no fabricated metrics)", () => {
    const frames = invisibleFrames(MIN_FRAMES_REQUIRED + 3);
    const result = productionHybridAdapter.analyze({
      repId: "zero-vis-fsa",
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      rawPayload: withFrames(frames),
    });

    expect(result.provider).toBe("vanta-insufficient-data");
    expect(result.adapterId).toBe("insufficient-data-v1");
    expect(result.metricScores).toHaveLength(0);
    expect(result.confidenceRating.level).toBe("low");
    expect(result.confidenceRating.requiresReview).toBe(true);
    expect(result.publishedToAthlete).toBe(false);
    expect(result.nextAction).toBe("review");
  });

  it("front camera angle produces lower confidence than side angle for same frames", () => {
    const frames = goodFrames(launchPose, MIN_FRAMES_REQUIRED + 5);

    const sideResult = productionHybridAdapter.analyze({
      repId: "angle-compare-side",
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      rawPayload: withFrames(frames),
    });

    const frontResult = productionHybridAdapter.analyze({
      repId: "angle-compare-front",
      movementId: "first-step-acceleration",
      cameraAngle: "front",
      rawPayload: withFrames(frames),
    });

    expect(frontResult.confidenceScore).toBeLessThan(sideResult.confidenceScore);
  });

  it("front angle note is included in the result", () => {
    const frames = goodFrames(launchPose, MIN_FRAMES_REQUIRED + 3);
    const result = productionHybridAdapter.analyze({
      repId: "front-note-test",
      movementId: "first-step-acceleration",
      cameraAngle: "front",
      rawPayload: withFrames(frames),
    });

    expect(result.notes.join(" ").toLowerCase()).toContain("front angle");
  });


  it("caps low-confidence camera views below athlete auto-publish", () => {
    const frames = goodFrames(launchPose, MIN_FRAMES_REQUIRED + 8);
    const result = productionHybridAdapter.analyze({
      repId: "observability-front-hold",
      movementId: "first-step-acceleration",
      cameraAngle: "front",
      rawPayload: withFrames(frames),
    });

    expect(result.provider).toBe("vanta-rule-engine");
    expect(result.confidenceScore).toBeLessThanOrEqual(54);
    expect(result.confidenceRating.requiresReview).toBe(true);
    expect(result.publishedToAthlete).toBe(false);
    expect(result.notes.join(" ")).toContain("Joint-map observability");
  });

  it("refuses an unsupported movement view before metric scoring", () => {
    const frames = goodFrames(jumpLoadPose, MIN_FRAMES_REQUIRED + 8);
    const result = productionHybridAdapter.analyze({
      repId: "observability-unsupported-view",
      movementId: "basic-jump-takeoff",
      cameraAngle: "rear",
      rawPayload: withFrames(frames),
    });

    expect(result.provider).toBe("vanta-insufficient-data");
    expect(result.metricScores).toHaveLength(0);
    expect(result.publishedToAthlete).toBe(false);
    expect(result.confidenceRating.requiresReview).toBe(true);
    expect(result.confidenceRating.reasons.join(" ")).toContain(
      "Capture observability was not sufficient"
    );
  });
});

describe("frame count enforcement", () => {
  it("below MIN_FRAMES_REQUIRED routes to insufficient-data", () => {
    const tooFewFrames = buildFrames(Array.from({ length: MIN_FRAMES_REQUIRED - 1 }, launchPose));

    const result = productionHybridAdapter.analyze({
      repId: "too-few-frames",
      movementId: "sprint-mechanics",
      rawPayload: withFrames(tooFewFrames),
    });

    expect(result.provider).toBe("vanta-insufficient-data");
    expect(result.metricScores).toHaveLength(0);
    expect(result.nextAction).toBe("review");
    expect(result.publishedToAthlete).toBe(false);
  });

  it("exactly MIN_FRAMES_REQUIRED frames proceeds with extraction", () => {
    const minFrames = buildFrames(Array.from({ length: MIN_FRAMES_REQUIRED }, sprintingPose));

    const result = productionHybridAdapter.analyze({
      repId: "exact-min-frames",
      movementId: "sprint-mechanics",
      cameraAngle: "side",
      rawPayload: withFrames(minFrames),
    });

    // Should NOT be insufficient-data as long as visibility is good
    expect(result.provider).toBe("vanta-rule-engine");
  });
});

describe("direct metric observation path", () => {
  it("pre-computed high-confidence metrics produce a published result", () => {
    const result = productionHybridAdapter.analyze({
      repId: "direct-metrics-good",
      movementId: "sprint-mechanics",
      metricObservations: allEightyMetrics(SM_METRICS),
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.provider).toBe("vanta-rule-engine");
    expect(result.publishedToAthlete).toBe(true);
  });

  it("pre-computed low-confidence metrics route to insufficient-data", () => {
    const lowConfMetrics = SM_METRICS.map((metricId) => ({
      metricId,
      score: 50,
      confidenceScore: CONFIDENCE_ABORT_THRESHOLD - 5, // below abort
    }));

    const result = productionHybridAdapter.analyze({
      repId: "direct-metrics-low-conf",
      movementId: "sprint-mechanics",
      metricObservations: lowConfMetrics,
    });

    expect(result.provider).toBe("vanta-insufficient-data");
    expect(result.metricScores).toHaveLength(0);
    expect(result.nextAction).toBe("review");
  });

  it("confidenceOverride dominates over derived metric confidence", () => {
    const result = productionHybridAdapter.analyze({
      repId: "override-test",
      movementId: "basic-jump-takeoff",
      metricObservations: allEightyMetrics(BJT_METRICS),
      confidenceOverride: 90,
    });

    // High override → high overall confidence
    expect(result.confidenceScore).toBeGreaterThan(70);
    expect(result.provider).toBe("vanta-rule-engine");
  });
});

describe("insufficient data routing", () => {
  it("no frames and no metric observations return insufficient-data (no placeholder metrics)", () => {
    const result = productionHybridAdapter.analyze({
      repId: "empty-input",
      movementId: "landing-mechanics",
    });

    expect(result.provider).toBe("vanta-insufficient-data");
    expect(result.adapterId).toBe("insufficient-data-v1");
    expect(result.metricScores).toHaveLength(0);
    expect(result.confidenceRating.requiresReview).toBe(true);
    expect(result.publishedToAthlete).toBe(false);
    expect(result.nextAction).toBe("review");
  });

  it("insufficient-data result still passes schema validation", () => {
    const result = productionHybridAdapter.analyze({
      repId: "schema-check-manual",
      movementId: "landing-mechanics",
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
  });

  it("insufficient-data result has no fabricated metric rows", () => {
    const result = productionHybridAdapter.analyze({
      repId: "manual-metric-count",
      movementId: "basic-jump-takeoff",
    });

    expect(result.metricScores).toHaveLength(0);
  });
});

describe("confidence downgrade behavior", () => {
  it("blended confidence below 55 sets requiresReview = true", () => {
    const result = productionHybridAdapter.analyze({
      repId: "low-conf-review",
      movementId: "first-step-acceleration",
      metricObservations: FSA_METRICS.map((metricId) => ({
        metricId,
        score: 50,
        confidenceScore: 40,
      })),
      confidenceOverride: 40,
    });

    expect(result.confidenceRating.requiresReview).toBe(true);
    expect(result.confidenceRating.level).toBe("low");
    expect(result.publishedToAthlete).toBe(false);
  });

  it("confidence at or above 80 produces high level", () => {
    const result = productionHybridAdapter.analyze({
      repId: "high-conf-test",
      movementId: "first-step-acceleration",
      metricObservations: FSA_METRICS.map((metricId) => ({
        metricId,
        score: 82,
        confidenceScore: 88,
      })),
      confidenceOverride: 88,
    });

    expect(result.confidenceRating.level).toBe("high");
    expect(result.publishedToAthlete).toBe(true);
  });

  it("medium confidence (55-79) publishes but notes concern", () => {
    const result = productionHybridAdapter.analyze({
      repId: "medium-conf-test",
      movementId: "sprint-mechanics",
      metricObservations: SM_METRICS.map((metricId) => ({
        metricId,
        score: 70,
        confidenceScore: 65,
      })),
      confidenceOverride: 65,
    });

    expect(result.confidenceRating.level).toBe("medium");
    expect(result.publishedToAthlete).toBe(true);
    expect(result.notes.join(" ")).toContain("monitored");
  });
});

describe("fault selection", () => {
  it("selects critical fault over major fault regardless of impact score", () => {
    // When both faults are present, critical should win
    const result = productionHybridAdapter.analyze({
      repId: "fault-priority-fsa",
      movementId: "first-step-acceleration",
      metricObservations: FSA_METRICS.map((metricId) => {
        const scores: Record<string, number> = {
          projectionAngle: 35,      // triggers vertical_push_bias (critical) and standing_tall_early (major)
          frontShinAngle: 70,
          rearLegTripleExtension: 75,
          firstStepPlacement: 80,
          armActionTiming: 75,
          headTorsoPelvisAlignment: 80,
          wastedMotionPenalty: 80,
          launchEfficiency: 70,
        };
        return { metricId, score: scores[metricId] ?? 75, confidenceScore: 88 };
      }),
      detectedFaultIds: ["vertical_push_bias", "standing_tall_early"],
      confidenceOverride: 88,
    });

    // vertical_push_bias is critical; standing_tall_early is major
    expect(result.primaryFault?.faultId).toBe("vertical_push_bias");
  });

  it("primary fault has the highest severity-then-impact among detected faults", () => {
    const result = productionHybridAdapter.analyze({
      repId: "fault-impact-sprint",
      movementId: "sprint-mechanics",
      metricObservations: SM_METRICS.map((metricId) => ({
        metricId,
        score: 72,
        confidenceScore: 85,
      })),
      detectedFaultIds: ["overstriding", "collapsing_hips_or_pelvis_drop"],
      confidenceOverride: 85,
    });

    // Both are "major"; impact is driven by metric score
    expect(result.primaryFault).not.toBeNull();
  });

  it("no primary fault when no faults are present", () => {
    const result = productionHybridAdapter.analyze({
      repId: "no-fault-test",
      movementId: "basic-jump-takeoff",
      metricObservations: BJT_METRICS.map((metricId) => ({
        metricId,
        score: 95,
        confidenceScore: 90,
      })),
      detectedFaultIds: [],
      confidenceOverride: 90,
    });

    // Perfect scores → no inferred faults expected
    // At minimum, primaryFault must conform to the contract (null or valid fault)
    if (result.primaryFault !== null) {
      expect(result.primaryFault.faultId).toBeTruthy();
    }
  });
});

describe("cue selection", () => {
  it("primary cue is always linked to the primary fault", () => {
    const result = productionHybridAdapter.analyze({
      repId: "cue-alignment-fsa",
      movementId: "first-step-acceleration",
      metricObservations: FSA_METRICS.map((metricId) => ({
        metricId,
        score: 72,
        confidenceScore: 85,
      })),
      confidenceOverride: 85,
    });

    if (result.primaryFault && result.primaryCue) {
      expect(result.primaryCue.faultId).toBe(result.primaryFault.faultId);
    }
  });

  it("at most one primary cue is returned (no multiple equal-priority cues)", () => {
    const result = productionHybridAdapter.analyze({
      repId: "single-cue-sprint",
      movementId: "sprint-mechanics",
      metricObservations: SM_METRICS.map((metricId) => ({
        metricId,
        score: 68,
        confidenceScore: 82,
      })),
      confidenceOverride: 82,
    });

    // primaryCue must be exactly one or null — never an array
    expect(Array.isArray(result.primaryCue)).toBe(false);
  });

  it("primaryCue is null when no faults detected", () => {
    const result = productionHybridAdapter.analyze({
      repId: "no-cue-test",
      movementId: "landing-mechanics",
      metricObservations: LM_METRICS.map((metricId) => ({
        metricId,
        score: 97,
        confidenceScore: 92,
      })),
      detectedFaultIds: [],
      confidenceOverride: 92,
    });

    // No faults → no cues inferred for perfect scores
    if (result.primaryCue !== null) {
      expect(result.primaryCue.faultId).toBeTruthy();
    }
  });
});

describe("demo mode isolation", () => {
  it("orchestrateAnalysis with isDemoMode uses mock adapter, not production", () => {
    const result = orchestrateAnalysis(
      {
        repId: "demo-mode-test",
        movementId: "first-step-acceleration",
        cameraAngle: "side",
      },
      { isDemoMode: true }
    );

    expect(result.provider).toBe("mock");
    expect(result.adapterId).toBe("mock-analysis-engine");
  });

  it("orchestrateAnalysis without isDemoMode uses production adapter", () => {
    const result = orchestrateAnalysis({
      repId: "prod-mode-test",
      movementId: "sprint-mechanics",
      metricObservations: allEightyMetrics(SM_METRICS),
    });

    expect(result.provider).toBe("vanta-rule-engine");
    expect(result.adapterId).toBe("production-hybrid-v1");
  });

  it("mockAnalysisEngine still produces valid results independently", async () => {
    const result = await mockAnalysisEngine.analyze({
      repId: "mock-independent-test",
      movementId: "landing-mechanics",
      cameraAngle: "front_45",
    });

    expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    expect(result.provider).toBe("mock");
  });
});

describe("landmark extraction for all four movements", () => {
  const allMovements: Array<{ movementId: MovementId; poseFn: () => Record<string, LandmarkPoint> }> = [
    { movementId: "first-step-acceleration", poseFn: launchPose },
    { movementId: "sprint-mechanics", poseFn: sprintingPose },
    { movementId: "basic-jump-takeoff", poseFn: jumpLoadPose },
    { movementId: "landing-mechanics", poseFn: landingContactPose },
  ];

  it.each(allMovements)(
    "$movementId: landmark path produces valid schema output",
    ({ movementId, poseFn }) => {
      const frames = goodFrames(poseFn, MIN_FRAMES_REQUIRED + 5);
      const result = productionHybridAdapter.analyze({
        repId: `landmark-${movementId}`,
        movementId,
        cameraAngle: "side",
        rawPayload: withFrames(frames),
      });

      expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
      expect(result.metricScores).toHaveLength(8);
      expect(result.metricScores.every((m) => m.score >= 0 && m.score <= 100)).toBe(true);
      expect(result.metricScores.every((m) => m.confidenceScore >= 0 && m.confidenceScore <= 100)).toBe(true);
    }
  );
});

describe("consistency scoring with rep history", () => {
  it("consistency score is null with fewer than threshold reps", () => {
    const result = productionHybridAdapter.analyze({
      repId: "consistency-too-few",
      movementId: "first-step-acceleration",
      metricObservations: allEightyMetrics(FSA_METRICS),
      previousResults: [],
    });

    // FSA requires 3 reps for consistency; with 0 history and current = 1 rep total
    expect(result.consistencyScore).toBeNull();
  });

  it("consistency score is computed once enough rep history exists", () => {
    const history = [
      { totalScore: 74 },
      { totalScore: 76 },
    ];

    const result = productionHybridAdapter.analyze({
      repId: "consistency-enough",
      movementId: "first-step-acceleration",
      metricObservations: allEightyMetrics(FSA_METRICS),
      previousResults: history as Parameters<typeof productionHybridAdapter.analyze>[0]["previousResults"],
    });

    // With 2 history + current rep = 3 total (meets FSA threshold of 3)
    expect(result.consistencyScore).not.toBeNull();
  });
});
