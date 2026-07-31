/**
 * Result / Compare / Session — Server Action Tests
 *
 * Tests the three data-loading server actions introduced for the production
 * athlete flow:
 *
 *   getRepResultForAthleteAction
 *     1. Returns RepResultData when the athlete owns the rep and analysis exists
 *     2. Returns null when the rep belongs to a different athlete
 *     3. Returns null when the analysis bundle is missing (rep not yet scored)
 *
 *   getRepComparisonForAthleteAction
 *     4. Returns RepComparisonData when an explicit retryOfRepId is set
 *     5. Falls back to most-recent session rep when no retryOfRepId
 *     6. Returns null (gracefully) when no previous rep exists at all
 *
 *   getSessionSummaryForAthleteAction
 *     7. Returns SessionSummaryData with correct rep count and best rep score
 *     8. Returns null when the session belongs to a different athlete
 *     9. Reflects real session score when a session_scores row exists
 */

import { describe, expect, it, vi, beforeEach } from "vitest";

// ─── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(),
}));

vi.mock("@/lib/supabase/repositories/sessions", () => ({
  getRepAnalysisBundle: vi.fn(),
  writeRepAnalysis: vi.fn(),
  listAthleteSessions: vi.fn().mockResolvedValue([]),
  upsertSessionScore: vi.fn(),
  createSession: vi.fn(),
  updateSession: vi.fn(),
  createRepCapture: vi.fn(),
  updateRepCapture: vi.fn(),
  insertPoseFrames: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/supabase/repositories/coach-analysis-reconstructor", () => ({
  reconstructScoringResultFromBundle: vi.fn(),
  fromRepBand: vi.fn((band: string | null) => band ?? "developing"),
}));

vi.mock("@/lib/supabase/repositories/missions", () => ({
  listAthleteMissions: vi.fn().mockResolvedValue([]),
  createMission: vi.fn(),
  updateMission: vi.fn(),
  createAchievement: vi.fn(),
  listAthleteAchievements: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/supabase/repositories/analysis-mapper", () => ({
  mapScoringResultToWritePayload: vi.fn(),
}));

vi.mock("@/modules/analysis-adapters/analysis-orchestrator", () => ({
  orchestrateAnalysis: vi.fn(),
}));

vi.mock("@/modules/scoring-models", () => ({
  getScoringModel: vi.fn().mockReturnValue({
    id: "first-step-acceleration-v1",
    trialPassThreshold: 70,
  }),
}));

vi.mock("@/modules/missions", () => ({
  assignMissionFromRep: vi.fn(),
  evaluateTrialCompletion: vi.fn().mockReturnValue({
    completed: false,
    updatedMission: { status: "in-progress" },
  }),
}));

vi.mock("@/modules/achievements", () => ({ ACHIEVEMENTS: [] }));

vi.mock("@/modules/cues/library", () => ({
  CUE_LIBRARY: {
    "first-step-acceleration": [
      {
        id: "cue-001",
        athleteCue: "Drive through the heel",
        shortCue: "Heel drive",
        coachNote: "Focus on hip extension.",
        faultId: "fault-001",
      },
    ],
  },
}));

// ─── Imports ──────────────────────────────────────────────────────────────────

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getRepAnalysisBundle } from "@/lib/supabase/repositories/sessions";
import { reconstructScoringResultFromBundle } from "@/lib/supabase/repositories/coach-analysis-reconstructor";
import {
  getRepResultForAthleteAction,
  getRepComparisonForAthleteAction,
  getSessionSummaryForAthleteAction,
} from "@/app/app/actions";
import type { AnalysisStatus } from "@/lib/supabase/database.types";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const ATHLETE_ID = "athlete-uuid-001";
const OTHER_ATHLETE_ID = "athlete-uuid-002";
const SESSION_ID = "session-uuid-001";
const REP_A = "rep-uuid-aaa";
const REP_B = "rep-uuid-bbb";

function makeCapture(
  repId: string,
  opts: {
    athleteId?: string;
    sessionId?: string;
    movementId?: string;
    status?: AnalysisStatus;
    retryOfRepId?: string | null;
    capturedAt?: string;
  } = {}
) {
  return {
    id: repId,
    session_id: opts.sessionId ?? SESSION_ID,
    athlete_id: opts.athleteId ?? ATHLETE_ID,
    movement_id: opts.movementId ?? "first-step-acceleration",
    camera_angle: "side",
    analysis_status: opts.status ?? "completed",
    primary_score: null,
    rep_band: null,
    storage_bucket: null,
    video_path: null,
    thumbnail_bucket: null,
    thumbnail_path: null,
    duration_ms: null,
    captured_at: opts.capturedAt ?? "2026-04-07T10:00:00Z",
    upload_metadata: {
      source: "upload",
      cameraAngle: "side",
      retryOfRepId: opts.retryOfRepId ?? null,
    },
    created_at: "2026-04-07T10:00:00Z",
    updated_at: "2026-04-07T10:00:00Z",
  };
}

function makeAnalysisBundle(
  repId: string,
  score: number,
  opts?: { confidenceSummary?: unknown }
) {
  return {
    analysis: {
      id: `analysis-for-${repId}`,
      rep_capture_id: repId,
      movement_id: "first-step-acceleration",
      processor: "production",
      processor_version: "production-v1",
      primary_score: score,
      rep_band: "solid",
      next_action: "retry",
      manual_review_required: false,
      published_to_athlete: true,
      confidence_summary:
        opts?.confidenceSummary ?? {
          score: 82,
          level: "high",
          requiresReview: false,
          reasons: [],
        },
      score_breakdown: { totalScore: score, qualityScore: score - 2, band: "solid" },
      raw_output: { notes: [], metricScores: [] },
      analyzed_at: "2026-04-07T10:05:00Z",
      created_at: "2026-04-07T10:05:00Z",
    },
    metrics: [],
    faults: [],
    cues: [],
  };
}

function makeScoringResult(repId: string, score: number) {
  return {
    repId,
    movementId: "first-step-acceleration" as const,
    totalScore: score,
    qualityScore: score - 2,
    outputScore: null,
    consistencyScore: null,
    confidenceScore: 82,
    confidenceRating: {
      score: 82,
      level: "high" as const,
      requiresReview: false,
      reasons: [],
    },
    band: "solid" as const,
    metricScores: [
      {
        metricId: "m1",
        label: "Hip extension",
        dimension: "quality" as const,
        score,
        band: "solid" as const,
        weight: 0.4,
        confidenceScore: 82,
        rawValue: null,
      },
    ],
    detectedFaults: [],
    recommendedCues: [],
    primaryFault: null,
    primaryCue: null,
    nextAction: "retry" as const,
    provider: "production",
    adapterId: "production-v1",
    analyzedAt: "2026-04-07T10:05:00Z",
    notes: [],
    publishedToAthlete: true,
  };
}

// ─── Mock factory ─────────────────────────────────────────────────────────────

/**
 * Creates a Supabase client mock that:
 *  - auth.getUser → returns the given userId
 *  - from(table).select.eq.eq.maybeSingle → returns tableData[table] or null
 *  - from(table).select.eq.in.neq.order.limit → returns listData[table] or []
 *  - update chains → no-op (tracked by updateSpy if provided)
 */
function makeSupabaseMock(opts: {
  userId: string;
  tableData?: Record<string, unknown>;
  listData?: Record<string, unknown[]>;
}) {
  const { userId, tableData = {}, listData = {} } = opts;

  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: userId } },
        error: null,
      }),
    },
    from: vi.fn().mockImplementation((table: string) => {
      const single = tableData[table] ?? null;
      const list = listData[table] ?? [];

      const chain = new Proxy(
        {},
        {
          get(_t, prop: string): unknown {
            if (prop === "then") {
              return (resolve: (v: { data: unknown; error: null }) => void) =>
                Promise.resolve({ data: list, error: null }).then(resolve);
            }
            if (prop === "maybeSingle") {
              return () => Promise.resolve({ data: single, error: null });
            }
            if (prop === "single") {
              return () => Promise.resolve({ data: single, error: null });
            }
            return () => chain;
          },
        }
      );
      return chain;
    }),
  };
}

const mockedCreateClient = vi.mocked(createSupabaseServerComponentClient);
const mockedGetBundle = vi.mocked(getRepAnalysisBundle);
const mockedReconstruct = vi.mocked(reconstructScoringResultFromBundle);

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── 1. getRepResultForAthleteAction — valid rep ──────────────────────────────

describe("getRepResultForAthleteAction — result page loads real data", () => {
  it("returns RepResultData with correct scores and metadata for a valid rep", async () => {
    const capture = makeCapture(REP_A);
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: { rep_captures: capture },
      }) as never
    );

    const bundle = makeAnalysisBundle(REP_A, 78);
    mockedGetBundle.mockResolvedValue(bundle as never);
    mockedReconstruct.mockReturnValue(makeScoringResult(REP_A, 78) as never);

    const result = await getRepResultForAthleteAction(REP_A);

    expect(result).not.toBeNull();
    expect(result!.repId).toBe(REP_A);
    expect(result!.sessionId).toBe(SESSION_ID);
    expect(result!.totalScore).toBe(78);
    expect(result!.confidenceLevel).toBe("high");
    expect(result!.movementId).toBe("first-step-acceleration");
    expect(result!.source).toBe("upload");
    expect(result!.retryOfRepId).toBeNull();
    expect(result!.confidenceKnown).toBe(true);
    expect(result!.confidenceReasons).toEqual([]);
    expect(result!.coachReviewNote).toBeNull();
    expect(result!.hasStoredVideo).toBe(false);
  });

  it("sets hasStoredVideo when capture has private storage object", async () => {
    const capture = {
      ...makeCapture(REP_A),
      video_path: "athlete/session/rep/clip.mp4",
      storage_bucket: "rep-videos",
    };
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: { rep_captures: capture },
      }) as never
    );
    mockedGetBundle.mockResolvedValue(makeAnalysisBundle(REP_A, 78) as never);
    mockedReconstruct.mockReturnValue(makeScoringResult(REP_A, 78) as never);

    const result = await getRepResultForAthleteAction(REP_A);
    expect(result!.hasStoredVideo).toBe(true);
  });

  it("merges published coach override and note into RepResultData", async () => {
    const capture = makeCapture(REP_A);
    const coachReviewRow = {
      corrected_score: 91,
      corrected_fault_id: null,
      corrected_cue_id: null,
      notes: "Great effort — keep the torso quiet.",
      review_payload: { status: "overridden" },
    };

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: {
          rep_captures: capture,
          coach_reviews: coachReviewRow,
        },
        listData: { rep_captures: [] },
      }) as never
    );

    mockedGetBundle.mockResolvedValue(makeAnalysisBundle(REP_A, 78) as never);
    mockedReconstruct.mockReturnValue(makeScoringResult(REP_A, 78) as never);

    const result = await getRepResultForAthleteAction(REP_A);

    expect(result).not.toBeNull();
    expect(result!.totalScore).toBe(91);
    expect(result!.coachReviewNote).toBe("Great effort — keep the torso quiet.");
  });

  it("sets confidenceKnown false when confidence_summary is missing fields", async () => {
    const capture = makeCapture(REP_A);
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, tableData: { rep_captures: capture } }) as never
    );
    mockedGetBundle.mockResolvedValue(
      makeAnalysisBundle(REP_A, 78, { confidenceSummary: {} }) as never
    );
    mockedReconstruct.mockReturnValue(makeScoringResult(REP_A, 78) as never);

    const result = await getRepResultForAthleteAction(REP_A);

    expect(result).not.toBeNull();
    expect(result!.confidenceKnown).toBe(false);
    expect(result!.confidenceReasons).toEqual([]);
  });

  it("maps metricScores into the flat shape", async () => {
    const capture = makeCapture(REP_A);
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, tableData: { rep_captures: capture } }) as never
    );
    mockedGetBundle.mockResolvedValue(makeAnalysisBundle(REP_A, 75) as never);
    mockedReconstruct.mockReturnValue(makeScoringResult(REP_A, 75) as never);

    const result = await getRepResultForAthleteAction(REP_A);
    expect(result!.metricScores).toHaveLength(1);
    expect(result!.metricScores[0].metricId).toBe("m1");
    expect(result!.metricScores[0].score).toBe(75);
  });

  it("returns null when the rep belongs to a different athlete", async () => {
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: OTHER_ATHLETE_ID,
        tableData: { rep_captures: null },
      }) as never
    );

    const result = await getRepResultForAthleteAction(REP_A);
    expect(result).toBeNull();
    expect(mockedGetBundle).not.toHaveBeenCalled();
  });

  it("returns null when the analysis bundle is missing (not yet scored)", async () => {
    const capture = makeCapture(REP_A, { status: "queued" });
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, tableData: { rep_captures: capture } }) as never
    );
    mockedGetBundle.mockResolvedValue(null);

    const result = await getRepResultForAthleteAction(REP_A);
    expect(result).toBeNull();
  });

  it("sets hasComparisonRep true when retryOfRepId is present", async () => {
    const capture = makeCapture(REP_B, { retryOfRepId: REP_A });
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, tableData: { rep_captures: capture } }) as never
    );
    mockedGetBundle.mockResolvedValue(makeAnalysisBundle(REP_B, 80) as never);
    mockedReconstruct.mockReturnValue(makeScoringResult(REP_B, 80) as never);

    const result = await getRepResultForAthleteAction(REP_B);
    expect(result!.retryOfRepId).toBe(REP_A);
    expect(result!.hasComparisonRep).toBe(true);
  });
});

// ─── 2. getRepComparisonForAthleteAction — compare page ──────────────────────

describe("getRepComparisonForAthleteAction — compare page", () => {
  it("returns comparison data using retryOfRepId as the previous rep", async () => {
    const currentCapture = makeCapture(REP_B, { retryOfRepId: REP_A });
    // Mock: first maybeSingle → current capture; getRepAnalysisBundle calls happen outside supabase mock
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: { rep_captures: currentCapture },
        listData: { rep_captures: [] },
      }) as never
    );

    mockedGetBundle
      .mockResolvedValueOnce(makeAnalysisBundle(REP_B, 82) as never) // current
      .mockResolvedValueOnce(makeAnalysisBundle(REP_A, 75) as never); // previous

    mockedReconstruct
      .mockReturnValueOnce(makeScoringResult(REP_B, 82) as never) // current
      .mockReturnValueOnce(makeScoringResult(REP_A, 75) as never); // previous

    const result = await getRepComparisonForAthleteAction(REP_B);

    expect(result).not.toBeNull();
    expect(result!.current.repId).toBe(REP_B);
    expect(result!.current.totalScore).toBe(82);
    expect(result!.previous.repId).toBe(REP_A);
    expect(result!.previous.totalScore).toBe(75);
    expect(result!.deltaScore).toBe(7);
    expect(result!.improved).toBe(true);
  });

  it("computes metric deltas correctly", async () => {
    const currentCapture = makeCapture(REP_B, { retryOfRepId: REP_A });
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: { rep_captures: currentCapture },
        listData: { rep_captures: [] },
      }) as never
    );

    const currentResult = {
      ...makeScoringResult(REP_B, 82),
      metricScores: [
        { metricId: "m1", label: "Hip ext", dimension: "quality" as const, score: 80, band: "solid" as const, weight: 0.4, confidenceScore: 82, rawValue: null },
        { metricId: "m2", label: "Drive angle", dimension: "quality" as const, score: 60, band: "developing" as const, weight: 0.3, confidenceScore: 75, rawValue: null },
      ],
    };
    const previousResult = {
      ...makeScoringResult(REP_A, 75),
      metricScores: [
        { metricId: "m1", label: "Hip ext", dimension: "quality" as const, score: 72, band: "developing" as const, weight: 0.4, confidenceScore: 80, rawValue: null },
        { metricId: "m2", label: "Drive angle", dimension: "quality" as const, score: 65, band: "developing" as const, weight: 0.3, confidenceScore: 75, rawValue: null },
      ],
    };

    mockedGetBundle
      .mockResolvedValueOnce(makeAnalysisBundle(REP_B, 82) as never)
      .mockResolvedValueOnce(makeAnalysisBundle(REP_A, 75) as never);
    mockedReconstruct
      .mockReturnValueOnce(currentResult as never)
      .mockReturnValueOnce(previousResult as never);

    const result = await getRepComparisonForAthleteAction(REP_B);

    const improved = result!.improvedMetrics.find((m) => m.label === "Hip ext");
    const slipped = result!.slippedMetrics.find((m) => m.label === "Drive angle");

    expect(improved).toBeDefined();
    expect(improved!.delta).toBe(8); // 80 - 72
    expect(slipped).toBeDefined();
    expect(slipped!.delta).toBe(-5); // 60 - 65
  });

  it("returns null gracefully when no previous rep exists", async () => {
    const currentCapture = makeCapture(REP_B); // no retryOfRepId
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: { rep_captures: currentCapture },
        listData: { rep_captures: [] }, // no other reps in session or movement
      }) as never
    );

    mockedGetBundle.mockResolvedValueOnce(makeAnalysisBundle(REP_B, 80) as never);
    mockedReconstruct.mockReturnValueOnce(makeScoringResult(REP_B, 80) as never);

    const result = await getRepComparisonForAthleteAction(REP_B);
    expect(result).toBeNull();
  });

  it("returns null when the current rep belongs to a different athlete", async () => {
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: OTHER_ATHLETE_ID,
        tableData: { rep_captures: null },
      }) as never
    );

    const result = await getRepComparisonForAthleteAction(REP_B);
    expect(result).toBeNull();
  });
});

// ─── 3. getSessionSummaryForAthleteAction — session page ─────────────────────

describe("getSessionSummaryForAthleteAction — session page", () => {
  const SESSION_ROW = {
    id: SESSION_ID,
    athlete_id: ATHLETE_ID,
    movement_id: "first-step-acceleration",
    status: "completed",
    source: "athlete_app",
    started_at: "2026-04-07T09:00:00Z",
    ended_at: "2026-04-07T10:30:00Z",
    rep_count: 2,
    best_rep_id: null,
    metadata: {},
    created_at: "2026-04-07T09:00:00Z",
    updated_at: "2026-04-07T10:30:00Z",
  };

  function makeRealCapture(repId: string, capturedAt: string) {
    return {
      ...makeCapture(repId, { capturedAt }),
      primary_score: repId === REP_A ? 72 : 80,
    };
  }

  function makeAnalysis(repId: string, score: number) {
    return {
      id: `analysis-${repId}`,
      rep_capture_id: repId,
      primary_score: score,
      rep_band: "solid",
      confidence_summary: { level: "high", score: 82, requiresReview: false },
      score_breakdown: { totalScore: score, qualityScore: score - 2, band: "solid" },
    };
  }

  it("returns correct rep count and best rep score", async () => {
    const captureA = makeRealCapture(REP_A, "2026-04-07T09:10:00Z");
    const captureB = makeRealCapture(REP_B, "2026-04-07T09:20:00Z");
    const analysisA = makeAnalysis(REP_A, 72);
    const analysisB = makeAnalysis(REP_B, 80);

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: {
          sessions: SESSION_ROW,
          session_scores: null,
        },
        listData: {
          rep_captures: [captureA, captureB],
          rep_analyses: [analysisA, analysisB],
          recommended_cues: [],
        },
      }) as never
    );

    const result = await getSessionSummaryForAthleteAction(SESSION_ID);

    expect(result).not.toBeNull();
    expect(result!.repCount).toBe(2);
    expect(result!.bestScore).toBe(80);
    expect(result!.avgScore).toBe(76); // (72 + 80) / 2
    expect(result!.movementId).toBe("first-step-acceleration");
    expect(result!.isActive).toBe(false);
  });

  it("returns null when the session belongs to a different athlete", async () => {
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: OTHER_ATHLETE_ID,
        tableData: { sessions: null },
      }) as never
    );

    const result = await getSessionSummaryForAthleteAction(SESSION_ID);
    expect(result).toBeNull();
  });

  it("reflects real session score when a session_scores row exists", async () => {
    const captureA = makeRealCapture(REP_A, "2026-04-07T09:10:00Z");
    const analysisA = makeAnalysis(REP_A, 72);

    const sessionScoreRow = {
      session_id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      movement_id: "first-step-acceleration",
      overall_score: 74,
      average_score: 74,
      rep_count: 1,
      score_breakdown: {
        totalScore: 74,
        qualityScore: 72,
        bestScore: 78,
        latestScore: 72,
        consistencyScore: 85,
        band: "solid",
      },
      published_at: "2026-04-07T10:30:00Z",
      created_at: "2026-04-07T10:30:00Z",
      updated_at: "2026-04-07T10:30:00Z",
    };

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: {
          sessions: SESSION_ROW,
          session_scores: sessionScoreRow,
        },
        listData: {
          rep_captures: [captureA],
          rep_analyses: [analysisA],
          recommended_cues: [],
        },
      }) as never
    );

    const result = await getSessionSummaryForAthleteAction(SESSION_ID);

    expect(result!.sessionScore).not.toBeNull();
    expect(result!.sessionScore!.overall).toBe(74);
    expect(result!.sessionScore!.best).toBe(78);
    expect(result!.sessionScore!.consistency).toBe(85);
  });

  it("returns empty reps array and zero scores for a session with no analyzed reps", async () => {
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        tableData: {
          sessions: SESSION_ROW,
          session_scores: null,
        },
        listData: {
          rep_captures: [],
          rep_analyses: [],
          recommended_cues: [],
        },
      }) as never
    );

    const result = await getSessionSummaryForAthleteAction(SESSION_ID);

    expect(result!.repCount).toBe(0);
    expect(result!.reps).toHaveLength(0);
    expect(result!.bestScore).toBe(0);
    expect(result!.avgScore).toBe(0);
    expect(result!.sessionScore).toBeNull();
  });
});
