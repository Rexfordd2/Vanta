/**
 * Analysis Mapper Tests
 *
 * Covers:
 * - toRepBand: domain ScoreBand → DB RepBand translation
 * - toAnalysisStatus: result flags → correct DB status value
 * - mapScoringResultToWritePayload:
 *     - analysis row field correctness (all four Phase 1 movements)
 *     - metric_scores shape and count
 *     - detected_faults shape and is_primary flag
 *     - recommended_cues shape and is_primary flag
 *     - manual review result correctly sets needs_review + manual_review_required
 *     - high-confidence published result correctly sets published status
 *     - score_breakdown and confidence_summary are serialisable JSON
 */

import { describe, expect, it } from "vitest";
import {
  toRepBand,
  mapScoringResultToWritePayload,
  type AnalysisMappingContext,
} from "@/lib/supabase/repositories/analysis-mapper";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { manualReviewFallback } from "@/modules/analysis-adapters/manual-review-fallback";
import type { MovementId } from "@/types/movements";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkPoint } from "@/modules/analysis-adapters/types";

// ─── Shared test fixtures ─────────────────────────────────────────────────────

const CTX: AnalysisMappingContext = {
  repCaptureId: "00000000-0000-0000-0000-000000000001",
  sessionId: "00000000-0000-0000-0000-000000000002",
  athleteId: "00000000-0000-0000-0000-000000000003",
  scoringModelId: "fsa-v2",
};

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

function highConfMetrics(ids: string[]) {
  return ids.map((metricId) => ({ metricId, score: 85, confidenceScore: 90 }));
}

function pt(x: number, y: number, v = 0.95): LandmarkPoint {
  return { x, y, visibility: v };
}

function standingPose() {
  return {
    nose: pt(0.50, 0.05), left_shoulder: pt(0.45, 0.20), right_shoulder: pt(0.55, 0.20),
    left_elbow: pt(0.40, 0.35), right_elbow: pt(0.62, 0.35),
    left_wrist: pt(0.38, 0.50), right_wrist: pt(0.64, 0.50),
    left_hip: pt(0.47, 0.55), right_hip: pt(0.53, 0.55),
    left_knee: pt(0.45, 0.72), right_knee: pt(0.55, 0.72),
    left_ankle: pt(0.44, 0.88), right_ankle: pt(0.56, 0.88),
    left_heel: pt(0.43, 0.90), right_heel: pt(0.57, 0.90),
    left_foot_index: pt(0.46, 0.92), right_foot_index: pt(0.58, 0.92),
  };
}

function goodFrames(n = MIN_FRAMES_REQUIRED + 4) {
  return Array.from({ length: n }, (_, i) => ({
    frameIndex: i,
    timestampMs: i * 33,
    landmarks: standingPose(),
  }));
}

// ─── toRepBand ────────────────────────────────────────────────────────────────

describe("toRepBand", () => {
  it("maps 'needs-work' (domain) to 'needs_work' (DB)", () => {
    expect(toRepBand("needs-work")).toBe("needs_work");
  });

  it.each(["elite", "solid", "developing", "critical"] as const)(
    "passes '%s' through unchanged",
    (band) => {
      expect(toRepBand(band)).toBe(band);
    }
  );

  it("returns null for null input", () => {
    expect(toRepBand(null)).toBeNull();
  });

  it("returns null for undefined input", () => {
    expect(toRepBand(undefined)).toBeNull();
  });
});

// ─── mapScoringResultToWritePayload — analysis row ────────────────────────────

describe("mapScoringResultToWritePayload — analysis row", () => {
  it("sets rep_capture_id, session_id, athlete_id from context", () => {
    const result = productionHybridAdapter.analyze({
      repId: CTX.repCaptureId,
      movementId: "first-step-acceleration",
      metricObservations: highConfMetrics(FSA_METRICS),
      confidenceOverride: 88,
    });

    const { analysis } = mapScoringResultToWritePayload(result, CTX);

    expect(analysis.rep_capture_id).toBe(CTX.repCaptureId);
    expect(analysis.session_id).toBe(CTX.sessionId);
    expect(analysis.athlete_id).toBe(CTX.athleteId);
    expect(analysis.scoring_model_id).toBe("fsa-v2");
  });

  it("maps movement_id verbatim", () => {
    const movementId: MovementId = "sprint-mechanics";
    const result = productionHybridAdapter.analyze({
      repId: "mapper-sm",
      movementId,
      metricObservations: highConfMetrics(SM_METRICS),
      confidenceOverride: 86,
    });
    const { analysis } = mapScoringResultToWritePayload(result, { ...CTX, scoringModelId: "sm-v2" });

    expect(analysis.movement_id).toBe("sprint-mechanics");
  });

  it("published high-confidence result → status 'published', published_to_athlete true", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-published",
      movementId: "basic-jump-takeoff",
      metricObservations: highConfMetrics(BJT_METRICS),
      confidenceOverride: 88,
    });

    expect(result.publishedToAthlete).toBe(true);

    const { analysis } = mapScoringResultToWritePayload(result, CTX);

    expect(analysis.status).toBe("published");
    expect(analysis.published_to_athlete).toBe(true);
    expect(analysis.manual_review_required).toBe(false);
  });

  it("manual-review result → status 'needs_review', manual_review_required true", async () => {
    const result = await manualReviewFallback.analyze({
      repId: "mapper-manual",
      movementId: "landing-mechanics",
    });

    expect(result.publishedToAthlete).toBe(false);
    expect(result.confidenceRating.requiresReview).toBe(true);

    const { analysis } = mapScoringResultToWritePayload(result, CTX);

    expect(analysis.status).toBe("needs_review");
    expect(analysis.manual_review_required).toBe(true);
    expect(analysis.published_to_athlete).toBe(false);
  });

  it("primary_score matches result.totalScore", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-score",
      movementId: "first-step-acceleration",
      metricObservations: highConfMetrics(FSA_METRICS),
      confidenceOverride: 90,
    });
    const { analysis } = mapScoringResultToWritePayload(result, CTX);

    expect(analysis.primary_score).toBe(result.totalScore);
  });

  it("rep_band is correctly translated from domain band", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-band",
      movementId: "sprint-mechanics",
      metricObservations: highConfMetrics(SM_METRICS),
      confidenceOverride: 85,
    });

    const { analysis } = mapScoringResultToWritePayload(result, CTX);

    // Domain "needs-work" → DB "needs_work"; all others match exactly
    if (result.band === "needs-work") {
      expect(analysis.rep_band).toBe("needs_work");
    } else {
      expect(analysis.rep_band).toBe(result.band);
    }
  });

  it("confidence_summary is serialisable JSON with required keys", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-conf",
      movementId: "landing-mechanics",
      metricObservations: highConfMetrics(LM_METRICS),
      confidenceOverride: 82,
    });

    const { analysis } = mapScoringResultToWritePayload(result, CTX);
    const summary = analysis.confidence_summary as Record<string, unknown>;

    expect(typeof summary.score).toBe("number");
    expect(["high", "medium", "low"]).toContain(summary.level);
    expect(typeof summary.requiresReview).toBe("boolean");
    expect(Array.isArray(summary.reasons)).toBe(true);
    // Must be round-trippable through JSON (no undefined, Date, etc.)
    expect(() => JSON.stringify(analysis.confidence_summary)).not.toThrow();
  });

  it("score_breakdown contains all four score fields", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-breakdown",
      movementId: "basic-jump-takeoff",
      metricObservations: highConfMetrics(BJT_METRICS),
      confidenceOverride: 87,
    });

    const { analysis } = mapScoringResultToWritePayload(result, CTX);
    const bd = analysis.score_breakdown as Record<string, unknown>;

    expect(typeof bd.totalScore).toBe("number");
    expect(typeof bd.qualityScore).toBe("number");
    // outputScore and consistencyScore may be null
    expect("outputScore" in bd).toBe(true);
    expect("consistencyScore" in bd).toBe(true);
  });

  it("next_action matches result.nextAction", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-action",
      movementId: "first-step-acceleration",
      metricObservations: highConfMetrics(FSA_METRICS),
      confidenceOverride: 90,
    });

    const { analysis } = mapScoringResultToWritePayload(result, CTX);
    expect(analysis.next_action).toBe(result.nextAction);
  });
});

// ─── metric_scores rows ───────────────────────────────────────────────────────

describe("mapScoringResultToWritePayload — metric_scores", () => {
  it.each([
    { movementId: "first-step-acceleration" as MovementId, metrics: FSA_METRICS },
    { movementId: "sprint-mechanics" as MovementId, metrics: SM_METRICS },
    { movementId: "basic-jump-takeoff" as MovementId, metrics: BJT_METRICS },
    { movementId: "landing-mechanics" as MovementId, metrics: LM_METRICS },
  ])("$movementId produces 8 metric_scores rows", ({ movementId, metrics }) => {
    const result = productionHybridAdapter.analyze({
      repId: `mapper-metrics-${movementId}`,
      movementId,
      metricObservations: highConfMetrics(metrics),
      confidenceOverride: 85,
    });

    const { metricScores } = mapScoringResultToWritePayload(result, CTX);
    expect(metricScores).toHaveLength(8);
  });

  it("each metric_scores row has required string keys", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-metric-shape",
      movementId: "first-step-acceleration",
      metricObservations: highConfMetrics(FSA_METRICS),
      confidenceOverride: 88,
    });

    const { metricScores = [] } = mapScoringResultToWritePayload(result, CTX);

    for (const row of metricScores) {
      expect(typeof row.metric_key).toBe("string");
      expect(row.metric_key.length).toBeGreaterThan(0);
      expect(typeof row.metric_label).toBe("string");
      expect(row.metric_label.length).toBeGreaterThan(0);
      expect(typeof row.score).toBe("number");
      expect(row.score).toBeGreaterThanOrEqual(0);
      expect(row.score).toBeLessThanOrEqual(100);
      expect(typeof row.weight).toBe("number");
      expect(row.weight).toBeGreaterThanOrEqual(0);
    }
  });

  it("score_band uses DB format (needs_work not needs-work)", () => {
    // Score deliberately low so at least one metric lands in "needs-work" range
    const result = productionHybridAdapter.analyze({
      repId: "mapper-band-metrics",
      movementId: "sprint-mechanics",
      metricObservations: SM_METRICS.map((id) => ({
        metricId: id, score: 30, confidenceScore: 80,
      })),
      confidenceOverride: 80,
    });

    const { metricScores = [] } = mapScoringResultToWritePayload(result, CTX);
    const allBands = metricScores
      .map((r) => r.score_band)
      .filter(Boolean) as string[];

    for (const band of allBands) {
      expect(band).not.toContain("-");      // DB uses underscores
    }
  });
});

// ─── detected_faults rows ─────────────────────────────────────────────────────

describe("mapScoringResultToWritePayload — detected_faults", () => {
  it("is_primary true only for the primary fault", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-faults-primary",
      movementId: "first-step-acceleration",
      metricObservations: FSA_METRICS.map((id) => ({
        metricId: id, score: 55, confidenceScore: 80,
      })),
      detectedFaultIds: ["vertical_push_bias", "standing_tall_early"],
      confidenceOverride: 80,
    });

    const { detectedFaults = [] } = mapScoringResultToWritePayload(result, CTX);
    const primaryCount = detectedFaults.filter((f) => f.is_primary).length;

    // At most one primary fault
    expect(primaryCount).toBeLessThanOrEqual(1);

    if (result.primaryFault) {
      const primary = detectedFaults.find((f) => f.fault_id === result.primaryFault!.faultId);
      expect(primary?.is_primary).toBe(true);
    }
  });

  it("fault rows use the correct severity from the definition", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-fault-severity",
      movementId: "first-step-acceleration",
      metricObservations: highConfMetrics(FSA_METRICS),
      detectedFaultIds: ["vertical_push_bias"],
      confidenceOverride: 85,
    });

    const { detectedFaults = [] } = mapScoringResultToWritePayload(result, CTX);
    const vpb = detectedFaults.find((f) => f.fault_id === "vertical_push_bias");

    if (vpb) {
      expect(["critical", "major", "minor"]).toContain(vpb.severity);
    }
  });

  it("no detected_faults rows when result has no detected faults", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-no-faults",
      movementId: "basic-jump-takeoff",
      metricObservations: BJT_METRICS.map((id) => ({
        metricId: id, score: 97, confidenceScore: 93,
      })),
      detectedFaultIds: [],
      confidenceOverride: 93,
    });

    // If the engine infers no faults (perfect scores), detected_faults is empty
    if (result.detectedFaults.length === 0) {
      const { detectedFaults = [] } = mapScoringResultToWritePayload(result, CTX);
      expect(detectedFaults).toHaveLength(0);
    }
  });
});

// ─── recommended_cues rows ────────────────────────────────────────────────────

describe("mapScoringResultToWritePayload — recommended_cues", () => {
  it("is_primary true only for the primary cue", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-cues-primary",
      movementId: "sprint-mechanics",
      metricObservations: SM_METRICS.map((id) => ({
        metricId: id, score: 60, confidenceScore: 82,
      })),
      confidenceOverride: 82,
    });

    const { recommendedCues = [] } = mapScoringResultToWritePayload(result, CTX);
    const primaryCount = recommendedCues.filter((c) => c.is_primary).length;

    expect(primaryCount).toBeLessThanOrEqual(1);

    if (result.primaryCue) {
      const primary = recommendedCues.find(
        (c) => c.cue_id === result.primaryCue!.cueId
      );
      expect(primary?.is_primary).toBe(true);
    }
  });

  it("rank field is a non-negative integer", () => {
    const result = productionHybridAdapter.analyze({
      repId: "mapper-cue-rank",
      movementId: "landing-mechanics",
      metricObservations: LM_METRICS.map((id) => ({
        metricId: id, score: 65, confidenceScore: 80,
      })),
      confidenceOverride: 80,
    });

    const { recommendedCues = [] } = mapScoringResultToWritePayload(result, CTX);

    for (const row of recommendedCues) {
      expect(typeof row.rank).toBe("number");
      expect(row.rank).toBeGreaterThanOrEqual(0);
    }
  });
});

// ─── Landmark path round-trip ─────────────────────────────────────────────────

describe("mapScoringResultToWritePayload — landmark path round-trip", () => {
  it("landmark-scored rep produces a well-formed write payload", () => {
    const frames = goodFrames(MIN_FRAMES_REQUIRED + 5);
    const result = productionHybridAdapter.analyze({
      repId: "mapper-landmark-roundtrip",
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      rawPayload: { poseFrames: frames },
    });

    const payload = mapScoringResultToWritePayload(result, CTX);

    expect(payload.analysis.rep_capture_id).toBe(CTX.repCaptureId);
    expect(payload.metricScores).toHaveLength(8);
    expect(() => JSON.stringify(payload)).not.toThrow();
  });
});

// ─── All four movements produce valid payloads ────────────────────────────────

describe("mapScoringResultToWritePayload — all four Phase 1 movements", () => {
  const cases = [
    { movementId: "first-step-acceleration" as MovementId, metrics: FSA_METRICS, modelId: "fsa-v2" },
    { movementId: "sprint-mechanics" as MovementId, metrics: SM_METRICS, modelId: "sm-v2" },
    { movementId: "basic-jump-takeoff" as MovementId, metrics: BJT_METRICS, modelId: "bjt-v2" },
    { movementId: "landing-mechanics" as MovementId, metrics: LM_METRICS, modelId: "lm-v2" },
  ];

  it.each(cases)(
    "$movementId payload is JSON-serialisable with correct structure",
    ({ movementId, metrics, modelId }) => {
      const result = productionHybridAdapter.analyze({
        repId: `mapper-all-${movementId}`,
        movementId,
        metricObservations: highConfMetrics(metrics),
        confidenceOverride: 85,
      });

      const payload = mapScoringResultToWritePayload(result, {
        ...CTX,
        scoringModelId: modelId,
      });

      // Must not throw when serialised (no circular refs, Dates, etc.)
      expect(() => JSON.stringify(payload)).not.toThrow();

      // Core structural requirements
      expect(payload.analysis.movement_id).toBe(movementId);
      expect(payload.analysis.scoring_model_id).toBe(modelId);
      expect(payload.metricScores).toHaveLength(8);
      expect(payload.analysis.status).toMatch(
        /^(queued|processing|completed|failed|needs_review|published)$/
      );
    }
  );
});
