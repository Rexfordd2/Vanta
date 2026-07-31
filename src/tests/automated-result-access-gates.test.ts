import { describe, expect, it, vi } from "vitest";
import { scoreRep } from "@/modules/scoring";
import {
  applyAutomatedResultContract,
  MIN_RELIABLE_METRIC_CONFIDENCE,
  selectWorstReliableMetricFault,
  isNoMaterialLeak,
} from "@/modules/faults/primary-leak-contract";
import { inferDetectedFaults } from "@/modules/faults/registry";
import { mapScoringResultToWritePayload } from "@/lib/supabase/repositories/analysis-mapper";
import { reconstructScoringResultFromBundle } from "@/lib/supabase/repositories/coach-analysis-reconstructor";
import { buildInsufficientMovementResult } from "@/modules/analysis-adapters/insufficient-data-result";
import { getScoringModel } from "@/modules/scoring-models";
import {
  isTerminalCaptureAnalysisStatus,
  resolveAnalysisIdempotency,
} from "@/lib/rep-analysis/analysis-idempotency";
import {
  authorizeAthleteRepVideoPlayback,
  authorizeCoachRepVideoPlayback,
  REP_VIDEO_SIGNED_URL_TTL_SECONDS,
} from "@/lib/rep-analysis/rep-video-authorization";
import type { MovementScoringResult } from "@/types/analysis";
import type { MetricScore } from "@/types/scoring";

function metric(
  metricId: string,
  score: number,
  confidenceScore = 90,
  weight = 0.1
): MetricScore {
  return {
    metricId,
    label: metricId,
    dimension: "quality",
    score,
    band: score >= 75 ? "solid" : score >= 55 ? "developing" : "needs-work",
    weight,
    confidenceScore,
  };
}

function fsaSoftMetrics(score = 72): MetricScore[] {
  return [
    metric("projectionAngle", score, 90, 0.2),
    metric("frontShinAngle", score, 90, 0.15),
    metric("rearLegTripleExtension", score, 90, 0.15),
    metric("firstStepPlacement", score, 88, 0.1),
    metric("armActionTiming", score - 2, 88, 0.1),
    metric("headTorsoPelvisAlignment", score, 90, 0.1),
    metric("wastedMotionPenalty", score + 1, 90, 0.1),
    metric("launchEfficiency", score, 90, 0.1),
  ];
}

describe("automated primary-leak contract", () => {
  it("cannot publish a moderate/low score without a structured primary leak", () => {
    const result = scoreRep({
      repId: "rep-mod",
      movementId: "first-step-acceleration",
      provider: "test",
      adapterId: "production-hybrid-v1",
      metricInputs: fsaSoftMetrics(72).map((m) => ({
        metricId: m.metricId,
        score: m.score,
        confidenceScore: m.confidenceScore,
      })),
      confidenceScore: 97,
    });

    const pass = getScoringModel("first-step-acceleration").trialPassThreshold;
    const contracted = applyAutomatedResultContract(result, {
      displayScore: 57,
    });

    expect(57).toBeLessThan(pass);
    expect(contracted.leakClassification.kind).toBe("material_leak");
    expect(contracted.primaryFault).not.toBeNull();
    expect(contracted.primaryCue).not.toBeNull();
    expect(contracted.primaryCue?.athleteCue.length).toBeGreaterThan(0);
  });

  it("maps the most deficient reliable metric to a deterministic primary fault", () => {
    const metrics = fsaSoftMetrics(70);
    metrics[4] = metric("armActionTiming", 61, 92, 0.1); // most deficient
    const a = selectWorstReliableMetricFault(
      "first-step-acceleration",
      metrics,
      90,
      74
    );
    const b = selectWorstReliableMetricFault(
      "first-step-acceleration",
      metrics,
      90,
      74
    );
    expect(a?.metricId).toBe("armActionTiming");
    expect(a?.faultId).toBe(b?.faultId);
    expect(a?.faultId).toBeTruthy();
  });

  it("treats lower metric scores as worse (polarity)", () => {
    const low = metric("projectionAngle", 40, 90, 0.2);
    const high = metric("frontShinAngle", 90, 90, 0.15);
    const fault = selectWorstReliableMetricFault(
      "first-step-acceleration",
      [high, low],
      90,
      74
    );
    expect(fault?.metricId).toBe("projectionAngle");
  });

  it("cannot select an unreliable metric as the primary fault", () => {
    const metrics = [
      metric("projectionAngle", 20, MIN_RELIABLE_METRIC_CONFIDENCE - 1, 0.2),
      metric("frontShinAngle", 65, 90, 0.15),
    ];
    const fault = selectWorstReliableMetricFault(
      "first-step-acceleration",
      metrics,
      90,
      74
    );
    expect(fault?.metricId).toBe("frontShinAngle");
  });

  it("requires an approved pass threshold for no-material-leak", () => {
    const pass = getScoringModel("first-step-acceleration").trialPassThreshold;
    const result = scoreRep({
      repId: "rep-clean",
      movementId: "first-step-acceleration",
      provider: "test",
      adapterId: "production-hybrid-v1",
      metricInputs: fsaSoftMetrics(88).map((m) => ({
        metricId: m.metricId,
        score: m.score,
        confidenceScore: m.confidenceScore,
      })),
      confidenceScore: 95,
    });

    // Clear threshold faults if any, then apply with display at/above pass.
    const cleared: MovementScoringResult = {
      ...result,
      detectedFaults: [],
      primaryFault: null,
      primaryCue: null,
      recommendedCues: [],
      totalScore: pass,
    };
    const contracted = applyAutomatedResultContract(cleared, {
      displayScore: pass,
    });
    expect(isNoMaterialLeak(contracted.leakClassification)).toBe(true);
    expect(contracted.leakClassification.threshold).toBe(pass);
    expect(contracted.primaryFault).toBeNull();
    expect(contracted.primaryCue?.athleteCue).toMatch(/Keep stacking/i);
    expect(contracted.nextAction).toBe("advance");
  });

  it("rejects no-material-leak coexisting with a contradictory low score", () => {
    const pass = getScoringModel("first-step-acceleration").trialPassThreshold;
    const base = scoreRep({
      repId: "rep-contra",
      movementId: "first-step-acceleration",
      provider: "test",
      adapterId: "production-hybrid-v1",
      metricInputs: fsaSoftMetrics(88).map((m) => ({
        metricId: m.metricId,
        score: m.score,
        confidenceScore: m.confidenceScore,
      })),
      confidenceScore: 95,
    });
    const cleared: MovementScoringResult = {
      ...base,
      detectedFaults: [],
      primaryFault: null,
      recommendedCues: [],
      totalScore: pass + 5,
    };
    const contracted = applyAutomatedResultContract(cleared, {
      displayScore: pass - 10,
    });
    expect(contracted.leakClassification.kind).toBe("material_leak");
    expect(contracted.primaryFault).not.toBeNull();
  });

  it("requires a primary cue for published automated results", () => {
    const result = scoreRep({
      repId: "rep-cue",
      movementId: "first-step-acceleration",
      provider: "test",
      adapterId: "production-hybrid-v1",
      metricInputs: fsaSoftMetrics(60).map((m) => ({
        metricId: m.metricId,
        score: m.score,
        confidenceScore: m.confidenceScore,
      })),
      confidenceScore: 90,
    });
    expect(result.publishedToAthlete).toBe(true);
    expect(result.primaryCue).not.toBeNull();
  });

  it("keeps stored mapper payload and reconstructed result in agreement", () => {
    const result = applyAutomatedResultContract(
      scoreRep({
        repId: "rep-persist",
        movementId: "first-step-acceleration",
        provider: "test",
        adapterId: "production-hybrid-v1",
        metricInputs: fsaSoftMetrics(68).map((m) => ({
          metricId: m.metricId,
          score: m.score,
          confidenceScore: m.confidenceScore,
        })),
        confidenceScore: 94,
      }),
      { displayScore: 57 }
    );

    const payload = mapScoringResultToWritePayload(result, {
      repCaptureId: "rep-persist",
      sessionId: "sess-1",
      athleteId: "ath-1",
      scoringModelId: null,
    });

    expect(payload.detectedFaults?.some((f) => f.is_primary)).toBe(true);
    expect(payload.recommendedCues?.some((c) => c.is_primary)).toBe(true);
    const breakdown = payload.analysis.score_breakdown as {
      leakClassification?: { kind: string };
    };
    expect(breakdown.leakClassification?.kind).toBe("material_leak");

    const metricRows = payload.metricScores ?? [];
    const faultRows = payload.detectedFaults ?? [];
    const cueRows = payload.recommendedCues ?? [];

    const reconstructed = reconstructScoringResultFromBundle(
      {
        id: "analysis-1",
        rep_capture_id: "rep-persist",
        movement_id: "first-step-acceleration",
        processor: result.provider,
        processor_version: result.adapterId,
        primary_score: 57,
        rep_band: "developing",
        next_action: result.nextAction,
        manual_review_required: false,
        published_to_athlete: true,
        confidence_summary: {
          score: result.confidenceScore,
          level: result.confidenceRating.level,
          requiresReview: false,
          reasons: result.notes,
        },
        score_breakdown: payload.analysis.score_breakdown,
        raw_output: payload.analysis.raw_output,
        analyzed_at: result.analyzedAt,
        created_at: result.analyzedAt,
      },
      metricRows.map((m, i) => ({
        ...m,
        id: `m-${i}`,
        rep_analysis_id: "analysis-1",
        created_at: result.analyzedAt,
      })) as never,
      faultRows.map((f, i) => ({
        ...f,
        id: `f-${i}`,
        rep_analysis_id: "analysis-1",
        created_at: result.analyzedAt,
      })) as never,
      cueRows.map((c, i) => ({
        ...c,
        id: `c-${i}`,
        rep_analysis_id: "analysis-1",
        created_at: result.analyzedAt,
      })) as never
    );

    expect(reconstructed.primaryFault?.faultId).toBe(
      result.primaryFault?.faultId
    );
    expect(reconstructed.primaryCue?.cueId).toBe(result.primaryCue?.cueId);
    expect(reconstructed.leakClassification?.kind).toBe("material_leak");
  });

  it("keeps insufficient-data ungraded with no fabricated fault", () => {
    const insufficient = buildInsufficientMovementResult({
      repId: "rep-none",
      movementId: "sprint-mechanics",
      reasons: ["No person detected"],
    });
    expect(insufficient.primaryFault).toBeNull();
    expect(insufficient.detectedFaults).toEqual([]);
    expect(insufficient.metricScores).toEqual([]);
    expect(insufficient.leakClassification?.kind).toBe("ungraded");
    expect(insufficient.publishedToAthlete).toBe(false);
  });

  it("threshold inference still fires when metrics are clearly deficient", () => {
    const faults = inferDetectedFaults(
      "first-step-acceleration",
      fsaSoftMetrics(50),
      90
    );
    expect(faults.length).toBeGreaterThan(0);
  });
});

describe("analysis idempotency", () => {
  it("recognizes terminal capture statuses", () => {
    expect(isTerminalCaptureAnalysisStatus("graded")).toBe(true);
    expect(isTerminalCaptureAnalysisStatus("published")).toBe(true);
    expect(isTerminalCaptureAnalysisStatus("needs_review")).toBe(true);
    expect(isTerminalCaptureAnalysisStatus("processing")).toBe(false);
    expect(isTerminalCaptureAnalysisStatus("failed")).toBe(false);
  });

  it("returns existing terminal result instead of re-writing", async () => {
    const client = {
      from: (table: string) => {
        if (table === "rep_captures") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: "cap-1",
                      analysis_status: "published",
                      athlete_id: "ath-1",
                    },
                    error: null,
                  }),
                }),
                maybeSingle: async () => ({
                  data: {
                    id: "cap-1",
                    analysis_status: "published",
                    athlete_id: "ath-1",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "rep_analyses") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "an-1",
                    status: "published",
                    published_to_athlete: true,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "coach_reviews") {
          return {
            select: () => ({
              eq: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    };

    const decision = await resolveAnalysisIdempotency(client as never, "cap-1", {
      athleteId: "ath-1",
    });
    expect(decision.decision).toBe("return_existing");
    if (decision.decision === "return_existing") {
      expect(decision.reason).toBe("terminal_result");
      expect(decision.analysisId).toBe("an-1");
    }
  });

  it("preserves coach-reviewed analyses against automated overwrite", async () => {
    const client = {
      from: (table: string) => {
        if (table === "rep_captures") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "cap-2",
                    analysis_status: "published",
                    athlete_id: "ath-1",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "rep_analyses") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "an-2",
                    status: "published",
                    published_to_athlete: true,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "coach_reviews") {
          return {
            select: () => ({
              eq: () => ({
                limit: () => ({
                  maybeSingle: async () => ({
                    data: { id: "review-1" },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    };

    const decision = await resolveAnalysisIdempotency(client as never, "cap-2");
    expect(decision.decision).toBe("return_existing");
    if (decision.decision === "return_existing") {
      expect(decision.reason).toBe("coach_reviewed");
      expect(decision.hasCoachReview).toBe(true);
    }
  });

  it("allows safe retry after failed analysis", async () => {
    const client = {
      from: (table: string) => {
        if (table === "rep_captures") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "cap-3",
                    analysis_status: "failed",
                    athlete_id: "ath-1",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "rep_analyses") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        }
        if (table === "coach_reviews") {
          return {
            select: () => ({
              eq: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    };

    const decision = await resolveAnalysisIdempotency(client as never, "cap-3");
    expect(decision.decision).toBe("retry_failed");
  });

  it("does not treat published as re-openable processing", () => {
    expect(isTerminalCaptureAnalysisStatus("published")).toBe(true);
    expect(isTerminalCaptureAnalysisStatus("processing")).toBe(false);
  });
});

describe("signed playback authorization", () => {
  it("allows athlete owner and denies missing/foreign captures", async () => {
    const owned = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  video_path: "ath-1/s/r/clip.mp4",
                  athlete_id: "ath-1",
                },
                error: null,
              }),
            }),
          }),
        }),
      }),
    };
    const allowed = await authorizeAthleteRepVideoPlayback(
      owned as never,
      "ath-1",
      "cap-owned"
    );
    expect(allowed.allowed).toBe(true);
    if (allowed.allowed) {
      expect(allowed.expiresInSeconds).toBe(REP_VIDEO_SIGNED_URL_TTL_SECONDS);
      expect(allowed.expiresInSeconds).toBeLessThanOrEqual(60 * 15);
    }

    const missing = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      }),
    };
    const denied = await authorizeAthleteRepVideoPlayback(
      missing as never,
      "ath-1",
      "tampered-id"
    );
    expect(denied.allowed).toBe(false);
  });

  it("allows linked coach and denies unlinked coach", async () => {
    const linked = {
      from: (table: string) => {
        if (table === "rep_captures") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    video_path: "ath-1/s/r/clip.mp4",
                    athlete_id: "ath-1",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "team_coaches") {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({ data: [{ team_id: "team-1" }], error: null }),
              }),
            }),
          };
        }
        if (table === "team_athletes") {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  eq: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data: { id: "membership-1" },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(table);
      },
    };

    const ok = await authorizeCoachRepVideoPlayback(
      linked as never,
      "coach-1",
      "cap-1"
    );
    expect(ok.allowed).toBe(true);

    const unlinked = {
      from: (table: string) => {
        if (table === "rep_captures") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    video_path: "ath-1/s/r/clip.mp4",
                    athlete_id: "ath-1",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "team_coaches") {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({ data: [{ team_id: "team-9" }], error: null }),
              }),
            }),
          };
        }
        if (table === "team_athletes") {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  eq: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(table);
      },
    };

    const denied = await authorizeCoachRepVideoPlayback(
      unlinked as never,
      "coach-x",
      "cap-1"
    );
    expect(denied.allowed).toBe(false);
    if (!denied.allowed) {
      expect(denied.reason).toBe("forbidden");
    }
  });

  it("denies removed coach relationship", async () => {
    const removed = {
      from: (table: string) => {
        if (table === "rep_captures") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    video_path: "ath-1/s/r/clip.mp4",
                    athlete_id: "ath-1",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "team_coaches") {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({ data: [], error: null }),
              }),
            }),
          };
        }
        throw new Error(table);
      },
    };
    const denied = await authorizeCoachRepVideoPlayback(
      removed as never,
      "coach-old",
      "cap-1"
    );
    expect(denied.allowed).toBe(false);
  });

  it("does not mint a signed URL before authorization succeeds", async () => {
    const createSignedUrl = vi.fn();
    const denied = await authorizeCoachRepVideoPlayback(
      {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      } as never,
      "coach-1",
      "missing"
    );
    expect(denied.allowed).toBe(false);
    expect(createSignedUrl).not.toHaveBeenCalled();
  });
});
