import { describe, expect, it, vi } from "vitest";
import { computeVideoGrade } from "@/modules/video-grading/compute-video-grade";
import {
  scoreJointAlignmentFromMetrics,
  scoreMovementQualityFromMetrics,
  scoreRepConsistency,
  scoreTempoSync,
  scoreVelocityFromMetrics,
  clampScore100,
} from "@/modules/video-grading/category-scores";
import type { MetricScore } from "@/types/scoring";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { computeVideoGradeForRepCapture } from "@/lib/rep-analysis/video-grade-for-result";
import { mapScoringResultToWritePayload } from "@/lib/supabase/repositories/analysis-mapper";

function qMetric(
  partial: Pick<MetricScore, "metricId" | "label" | "score" | "weight">
): MetricScore {
  return {
    dimension: "quality",
    band: "solid",
    confidenceScore: 80,
    ...partial,
  };
}

describe("video grading category scores", () => {
  it("clampScore100 handles NaN and out-of-range", () => {
    expect(clampScore100(Number.NaN)).toBe(0);
    expect(clampScore100(150)).toBe(100);
    expect(clampScore100(-10)).toBe(0);
  });

  it("scoreMovementQualityFromMetrics prefers non-alignment quality metrics", () => {
    const metrics = [
      qMetric({ metricId: "headTorsoPelvisAlignment", label: "Alignment", score: 40, weight: 1 }),
      qMetric({ metricId: "launchEfficiency", label: "Launch", score: 90, weight: 1 }),
    ];
    expect(scoreMovementQualityFromMetrics(metrics)).toBe(90);
  });

  it("scoreJointAlignmentFromMetrics targets alignment-tagged metrics", () => {
    const metrics = [
      qMetric({ metricId: "headTorsoPelvisAlignment", label: "Alignment", score: 50, weight: 1 }),
      qMetric({ metricId: "launchEfficiency", label: "Launch", score: 90, weight: 1 }),
    ];
    expect(scoreJointAlignmentFromMetrics(metrics)).toBe(50);
  });

  it("scoreVelocityFromMetrics returns null when source unavailable", () => {
    expect(scoreVelocityFromMetrics({ source: "unavailable", confidence: 0.9 })).toBeNull();
  });

  it("scoreVelocityFromMetrics returns null when confidence too low", () => {
    expect(
      scoreVelocityFromMetrics({
        source: "pose",
        confidence: 0.2,
        avgConcentricMps: 1.5,
        peakConcentricMps: 2.5,
      })
    ).toBeNull();
  });

  it("scoreTempoSync returns null without timing", () => {
    expect(scoreTempoSync({ targetBpm: 120 })).toBeNull();
  });

  it("scoreTempoSync returns value when durations match BPM grid", () => {
    const targetBpm = 60;
    const targetMs = 60000 / targetBpm;
    const s = scoreTempoSync({
      targetBpm,
      repDurationsMs: [targetMs, targetMs, targetMs],
      movementScore: 80,
    });
    expect(s).not.toBeNull();
    expect(s!).toBeGreaterThanOrEqual(95);
  });

  it("scoreRepConsistency uses engine score when provided", () => {
    expect(scoreRepConsistency({ engineConsistencyScore: 77, velocityMetrics: null })).toBe(77);
  });

  it("scoreRepConsistency derives from velocity reps when engine score missing", () => {
    const s = scoreRepConsistency({
      engineConsistencyScore: null,
      velocityMetrics: {
        repVelocities: [
          { avgMps: 1.0, peakMps: 1.2, confidence: 0.8 },
          { avgMps: 1.05, peakMps: 1.15, confidence: 0.8 },
        ],
      },
    });
    expect(s).not.toBeNull();
    expect(s!).toBeGreaterThan(80);
  });
});

describe("computeVideoGrade overall", () => {
  const baseArgs = {
    metricScores: [
      qMetric({ metricId: "m1", label: "Metric 1", score: 80, weight: 0.25 }),
      qMetric({ metricId: "kneeTracking", label: "Knee tracking", score: 70, weight: 0.25 }),
      qMetric({ metricId: "m3", label: "Metric 3", score: 90, weight: 0.25 }),
      qMetric({ metricId: "m4", label: "Metric 4", score: 85, weight: 0.25 }),
    ] as MetricScore[],
    engineQualityScore: 82,
    engineConsistencyScore: 70,
    poseFrameCount: 12,
    minPoseFramesRequired: 5,
    velocityMetrics: {
      source: "pose",
      confidence: 0.82,
      avgConcentricMps: 1.6,
      peakConcentricMps: 2.4,
      repVelocities: [
        { repIndex: 1, avgMps: 1.5, peakMps: 2.3, confidence: 0.8 },
        { repIndex: 2, avgMps: 1.55, peakMps: 2.35, confidence: 0.8 },
      ],
    },
    targetBpm: null as number | null,
    repTimestampsMs: null as number[] | null,
    repDurationsMs: null as number[] | null,
  };

  it("produces sufficient grades with weighted overall when data is strong", () => {
    const r = computeVideoGrade(baseArgs);
    expect(r.sufficient).toBe(true);
    expect(r.overall_score).not.toBeNull();
    expect(r.movement_quality_score).not.toBeNull();
    expect(r.joint_alignment_score).not.toBeNull();
    expect(r.velocity_score).not.toBeNull();
    expect(r.rep_consistency_score).not.toBeNull();
    expect(r.coaching_tips.length).toBeGreaterThanOrEqual(2);
  });

  it("marks insufficient when pose frame count is below minimum and no metrics exist", () => {
    const r = computeVideoGrade({
      ...baseArgs,
      metricScores: [],
      poseFrameCount: 1,
      additionalInsufficientReasons: undefined,
    });
    expect(r.sufficient).toBe(false);
    expect(r.overall_score).toBeNull();
    expect(r.insufficientReasons.some((x) => x.includes("pose frames"))).toBe(true);
  });

  it("marks insufficient when metrics are empty", () => {
    const r = computeVideoGrade({ ...baseArgs, metricScores: [] });
    expect(r.sufficient).toBe(false);
    expect(r.overall_score).toBeNull();
  });

  it("includes tempo when BPM and durations align", () => {
    const targetBpm = 60;
    const beatMs = 60000 / targetBpm;
    const r = computeVideoGrade({
      ...baseArgs,
      targetBpm,
      repDurationsMs: [beatMs, beatMs],
    });
    expect(r.tempo_sync_score).not.toBeNull();
  });

  it("surfaces additional insufficient reasons from the adapter", () => {
    const r = computeVideoGrade({
      ...baseArgs,
      metricScores: [],
      additionalInsufficientReasons: ["Camera obstructed mid-rep."],
    });
    expect(r.sufficient).toBe(false);
    expect(r.insufficientReasons.some((x) => x.includes("Camera obstructed"))).toBe(true);
  });
});

describe("video grade persistence integration (mocked supabase)", () => {
  it("writes videoGrade into score_breakdown on the analysis insert DTO", async () => {
    const result = productionHybridAdapter.analyze({
      repId: "00000000-0000-0000-0000-000000000099",
      movementId: "sprint-mechanics",
      metricObservations: [
        "postureAndProjection",
        "shinAnglesAndStrikePattern",
        "frontsideMechanics",
        "backsideRecoveryEfficiency",
        "armActionRhythm",
        "pelvisTrunkStability",
        "strideTimingRhythm",
        "contactEfficiencyProxy",
      ].map((metricId) => ({ metricId, score: 72, confidenceScore: 78 })),
      confidenceOverride: 78,
    });

    const fromMock = vi.fn((table: string) => {
      if (table === "rep_captures") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { upload_metadata: { targetBpm: 90 }, duration_ms: 5000 },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "sessions") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { device_metadata: {} },
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    });

    const supabase = { from: fromMock } as never;

    const videoGrade = await computeVideoGradeForRepCapture(
      supabase,
      "00000000-0000-0000-0000-000000000099",
      "00000000-0000-0000-0000-000000000088",
      result,
      undefined
    );

    const { analysis } = mapScoringResultToWritePayload(result, {
      repCaptureId: "00000000-0000-0000-0000-000000000099",
      sessionId: "00000000-0000-4000-8000-000000000088",
      athleteId: "00000000-0000-0000-0000-000000000077",
      scoringModelId: "sm-v2",
      videoGrade,
    });

    const bd = analysis.score_breakdown as unknown as { videoGrade?: { sufficient: boolean } };
    expect(bd.videoGrade).toBeDefined();
    expect(bd.videoGrade?.sufficient).toBe(true);
    expect(analysis.primary_score).toBe(videoGrade.overall_score);
  });
});
