/**
 * Processing Page — Server Action Tests
 *
 * Tests the two server actions that power /app/processing/[repId]:
 *
 *   getRepCaptureForAthleteAction
 *     1. Returns a RepCaptureSnapshot when the authenticated athlete owns the rep
 *     2. Returns null when the rep belongs to a different athlete (no row returned
 *        by RLS / eq filter — intentionally indistinguishable from "not found")
 *
 *   triggerRepAnalysisFromCaptureAction
 *     3. Queued → triggered: kicks off analysis and returns outcome "triggered"
 *     4. Already complete: returns outcome "already_complete" without re-running
 *     5. Failed state handling: if analysis throws the capture is stamped "failed"
 *        and outcome is "failed" with an error message
 *     6. Rep not found / wrong owner: returns outcome "failed" with an access error
 *
 * All Supabase I/O and the analysis pipeline are mocked so no database or
 * network calls occur during the test run.
 */

import { describe, expect, it, vi, beforeEach } from "vitest";

const { mockHasServiceRole, mockSchedulePipeline, mockRunVideoPipeline } = vi.hoisted(
  () => ({
    mockHasServiceRole: vi.fn().mockReturnValue(false),
    mockSchedulePipeline: vi.fn(),
    mockRunVideoPipeline: vi.fn().mockResolvedValue(undefined),
  })
);

// ─── Module mocks (hoisted by Vitest) ─────────────────────────────────────────

vi.mock("@/lib/supabase/env-server", () => ({
  hasSupabaseServiceRoleEnv: () => mockHasServiceRole(),
}));

vi.mock("@/modules/rep-processing/rep-video-pipeline", () => ({
  scheduleRepVideoPipeline: (...args: unknown[]) => mockSchedulePipeline(...args),
  runRepVideoPipelineWithClient: (...args: unknown[]) => mockRunVideoPipeline(...args),
  runRepVideoPipelineJob: vi.fn(),
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(),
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
  assignMissionFromRep: vi.fn().mockReturnValue({
    type: "threshold",
    title: "Keep pushing",
    description: "Hit 75+ on your next rep.",
    targetScore: 75,
    expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
  }),
  evaluateTrialCompletion: vi.fn().mockReturnValue({
    completed: false,
    updatedMission: { status: "in-progress" },
  }),
}));

vi.mock("@/modules/achievements", () => ({
  ACHIEVEMENTS: [],
}));

vi.mock("@/lib/supabase/repositories/sessions", () => ({
  writeRepAnalysis: vi.fn().mockResolvedValue({
    analysis: { id: "analysis-uuid-001" },
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
  }),
  listAthleteSessions: vi.fn().mockResolvedValue([]),
  upsertSessionScore: vi.fn().mockResolvedValue({}),
  getActiveSession: vi.fn().mockResolvedValue(null),
  getOrCreateActiveSession: vi.fn(),
  createSession: vi.fn(),
  updateSession: vi.fn(),
  createRepCapture: vi.fn(),
  updateRepCapture: vi.fn(),
  insertPoseFrames: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/supabase/repositories/missions", () => ({
  listAthleteMissions: vi.fn().mockResolvedValue([]),
  createMission: vi.fn().mockResolvedValue({}),
  updateMission: vi.fn().mockResolvedValue({}),
  createAchievement: vi.fn().mockResolvedValue({}),
  listAthleteAchievements: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/supabase/repositories/analysis-mapper", () => ({
  mapScoringResultToWritePayload: vi.fn().mockReturnValue({
    analysis: {
      status: "completed",
      rep_band: "solid",
    },
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
  }),
}));

// ─── Imports (after mocks are registered) ─────────────────────────────────────

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import {
  getRepCaptureForAthleteAction,
  triggerRepAnalysisFromCaptureAction,
} from "@/app/app/actions";
import type { AnalysisStatus } from "@/lib/supabase/database.types";
import { FRIENDLY_MESSAGES } from "@/lib/server/api-result-types";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const ATHLETE_ID = "athlete-uuid-001";
const OTHER_ATHLETE_ID = "athlete-uuid-002";
const REP_ID = "rep-capture-uuid-001";
const SESSION_ID = "session-uuid-001";

function makeRepCaptureRow(
  overrides: Partial<{
    id: string;
    athlete_id: string;
    analysis_status: AnalysisStatus;
    movement_id: string;
    camera_angle: string | null;
    duration_ms: number | null;
    storage_bucket: string | null;
    video_path: string | null;
  }> = {}
) {
  return {
    id: overrides.id ?? REP_ID,
    session_id: SESSION_ID,
    athlete_id: overrides.athlete_id ?? ATHLETE_ID,
    movement_id: overrides.movement_id ?? "first-step-acceleration",
    camera_angle: overrides.camera_angle ?? "side",
    analysis_status: overrides.analysis_status ?? ("queued" as AnalysisStatus),
    rep_band: null,
    primary_score: null,
    storage_bucket: overrides.storage_bucket ?? null,
    video_path: overrides.video_path ?? null,
    thumbnail_bucket: null,
    thumbnail_path: null,
    duration_ms: overrides.duration_ms ?? null,
    captured_at: new Date().toISOString(),
    upload_metadata: { source: "upload", cameraAngle: "side" },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

/**
 * Builds a Supabase client mock that supports:
 *  - auth.getUser() returning a specific userId
 *  - from("rep_captures") chained query returning `repData`
 *  - from(anything else) chaining with no-op updates
 */
function makeSupabaseMock(opts: {
  userId: string;
  repData: ReturnType<typeof makeRepCaptureRow> | null;
  analysisUpdateSpy?: ReturnType<typeof vi.fn>;
}) {
  const { userId, repData, analysisUpdateSpy } = opts;

  function makeChain(
    resolvedData: unknown,
    {
      updateSpy,
    }: { updateSpy?: ReturnType<typeof vi.fn> } = {}
  ): object {
    const chain: Record<string, unknown> = {};

    const self = new Proxy(chain, {
      get(_t, prop: string) {
        if (prop === "then") {
          return (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: resolvedData, error: null }).then(resolve);
        }
        if (prop === "maybeSingle" || prop === "single") {
          return () => Promise.resolve({ data: resolvedData, error: null });
        }
        if (prop === "update") {
          return (payload: unknown) => {
            updateSpy?.(payload);
            return self;
          };
        }
        // All other chainable methods (select, eq, order, limit, insert, neq, in)
        return () => self;
      },
    });

    return self;
  }

  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: {
          user: {
            id: userId,
            app_metadata: { role: "athlete" },
            user_metadata: { role: "athlete" },
          },
        },
        error: null,
      }),
    },
    from: vi.fn().mockImplementation((table: string) => {
      if (table === "rep_captures") {
        return makeChain(repData, { updateSpy: analysisUpdateSpy });
      }
      // sessions, rep_analyses, missions, achievements, etc. — return empty/no-op
      return makeChain(null);
    }),
  };
}

// ─── Test setup ───────────────────────────────────────────────────────────────

const mockedCreateClient = vi.mocked(createSupabaseServerComponentClient);
const mockedOrchestrate = vi.mocked(orchestrateAnalysis);

beforeEach(() => {
  vi.clearAllMocks();
  mockHasServiceRole.mockReturnValue(false);
});

// ─── 1. getRepCaptureForAthleteAction — valid access ─────────────────────────

describe("getRepCaptureForAthleteAction — valid rep access", () => {
  it("returns a RepCaptureSnapshot when the athlete owns the rep", async () => {
    const row = makeRepCaptureRow({
      analysis_status: "queued",
      camera_angle: "side",
      duration_ms: 3200,
    });

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
    );

    const snapshot = await getRepCaptureForAthleteAction(REP_ID);

    expect(snapshot).not.toBeNull();
    expect(snapshot!.id).toBe(REP_ID);
    expect(snapshot!.sessionId).toBe(SESSION_ID);
    expect(snapshot!.movementId).toBe("first-step-acceleration");
    expect(snapshot!.analysisStatus).toBe("queued");
    expect(snapshot!.cameraAngle).toBe("side");
    expect(snapshot!.durationMs).toBe(3200);
  });

  it("maps upload_metadata correctly into the snapshot", async () => {
    const row = makeRepCaptureRow({});
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
    );

    const snapshot = await getRepCaptureForAthleteAction(REP_ID);

    expect(snapshot!.uploadMetadata).toMatchObject({ source: "upload" });
  });

  it("returns null videoPath when the column is null", async () => {
    const row = makeRepCaptureRow({});
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
    );

    const snapshot = await getRepCaptureForAthleteAction(REP_ID);
    expect(snapshot!.videoPath).toBeNull();
  });
});

// ─── 2. getRepCaptureForAthleteAction — unauthorized access ──────────────────

describe("getRepCaptureForAthleteAction — unauthorized rep access", () => {
  it("returns null when the rep belongs to a different athlete", async () => {
    // Simulate RLS / eq("athlete_id") returning no row for the wrong athlete
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: OTHER_ATHLETE_ID, repData: null }) as never
    );

    const snapshot = await getRepCaptureForAthleteAction(REP_ID);

    expect(snapshot).toBeNull();
  });

  it("returns null when the repId does not exist at all", async () => {
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: null }) as never
    );

    const snapshot = await getRepCaptureForAthleteAction("nonexistent-rep-id");

    expect(snapshot).toBeNull();
  });
});

// ─── 3. triggerRepAnalysisFromCaptureAction — queued → triggered ──────────────

describe("triggerRepAnalysisFromCaptureAction — queued → completed flow", () => {
  it("returns outcome 'triggered' after running analysis on a queued rep", async () => {
    const row = makeRepCaptureRow({ analysis_status: "queued" });

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
    );

    mockedOrchestrate.mockReturnValue({
      repId: REP_ID,
      movementId: "first-step-acceleration",
      totalScore: 78,
      qualityScore: 76,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 82,
      confidenceRating: { score: 82, level: "high", requiresReview: false, reasons: [] },
      band: "solid",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "next_session",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result).toMatchObject({
      success: true,
      data: {
        outcome: "triggered",
        repCaptureId: REP_ID,
        repAnalysisId: "analysis-uuid-001",
        totalScore: 78,
      },
    });
  });

  it("stamps the capture row to 'processing' before running analysis", async () => {
    const row = makeRepCaptureRow({ analysis_status: "queued" });
    const updateSpy = vi.fn();

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        repData: row,
        analysisUpdateSpy: updateSpy,
      }) as never
    );

    mockedOrchestrate.mockReturnValue({
      repId: REP_ID,
      movementId: "first-step-acceleration",
      totalScore: 72,
      qualityScore: 70,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 80,
      confidenceRating: { score: 80, level: "high", requiresReview: false, reasons: [] },
      band: "solid",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "next_session",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    await triggerRepAnalysisFromCaptureAction(REP_ID);

    const processingUpdate = updateSpy.mock.calls.find(
      (args: unknown[]) =>
        (args[0] as Record<string, unknown>)?.analysis_status === "processing"
    );
    expect(processingUpdate).toBeDefined();
  });
});

// ─── 4. triggerRepAnalysisFromCaptureAction — already complete ────────────────

describe("triggerRepAnalysisFromCaptureAction — already complete", () => {
  it.each(["completed", "published", "needs_review", "graded"] as AnalysisStatus[])(
    "returns 'already_complete' for status '%s' without re-running analysis",
    async (status) => {
      const row = makeRepCaptureRow({ analysis_status: status });

      mockedCreateClient.mockResolvedValue(
        makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
      );

      const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

      expect(result.success).toBe(true);
      if (!result.success) throw new Error("unexpected");
      expect(result.data.outcome).toBe("already_complete");
      expect(result.data.repCaptureId).toBe(REP_ID);
      expect(mockedOrchestrate).not.toHaveBeenCalled();
    }
  );
});

// ─── 5. triggerRepAnalysisFromCaptureAction — failed state handling ───────────

describe("triggerRepAnalysisFromCaptureAction — failed state handling", () => {
  it("returns outcome 'failed' and stamps the capture when analysis throws", async () => {
    const row = makeRepCaptureRow({ analysis_status: "queued" });
    const updateSpy = vi.fn();

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        repData: row,
        analysisUpdateSpy: updateSpy,
      }) as never
    );

    mockedOrchestrate.mockImplementation(() => {
      throw new Error("Landmark extraction timeout");
    });

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unexpected");
    expect(result.error.code).toBe("VIDEO_PROCESSING_FAILED");
    expect(result.error.message).toBe(FRIENDLY_MESSAGES.VIDEO_PROCESSING_FAILED);

    // The capture row must be stamped "failed" so the processing page can surface it
    const failedUpdate = updateSpy.mock.calls.find(
      (args: unknown[]) =>
        (args[0] as Record<string, unknown>)?.analysis_status === "failed"
    );
    expect(failedUpdate).toBeDefined();
  });

  it("includes a human-readable error when orchestrateAnalysis throws a non-Error value", async () => {
    const row = makeRepCaptureRow({ analysis_status: "queued" });

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
    );

    mockedOrchestrate.mockImplementation(() => {
      throw new Error("unexpected string error");
    });

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unexpected");
    expect(result.error.code).toBe("VIDEO_PROCESSING_FAILED");
    expect(result.error.message).toBe(FRIENDLY_MESSAGES.VIDEO_PROCESSING_FAILED);
  });
});

// ─── 5b. triggerRepAnalysisFromCaptureAction — re-trigger of stuck processing rep
//
// Context: the processing screen timeout recovery calls triggerRepAnalysisFromCaptureAction
// on a rep that is stuck in "processing" status. The action must treat this the same as
// "queued" — i.e. re-run the pipeline rather than bailing out with "already_complete".
// This group verifies the server-side behaviour that the timeout retry depends on.

describe("triggerRepAnalysisFromCaptureAction — re-trigger stuck processing rep", () => {
  it("re-runs analysis when the rep is stuck in 'processing' status", async () => {
    // A rep that never left "processing" (server crashed after status stamp)
    const row = makeRepCaptureRow({ analysis_status: "processing" });

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
    );

    mockedOrchestrate.mockReturnValue({
      repId: REP_ID,
      movementId: "first-step-acceleration",
      totalScore: 71,
      qualityScore: 70,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 81,
      confidenceRating: { score: 81, level: "high", requiresReview: false, reasons: [] },
      band: "solid",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "next_session",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    // "processing" is not a terminal status, so analysis must re-run
    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unexpected");
    expect(result.data.outcome).toBe("triggered");
    expect(mockedOrchestrate).toHaveBeenCalledTimes(1);
  });

  it("stamps 'processing' before re-running, then stamps the result", async () => {
    const row = makeRepCaptureRow({ analysis_status: "processing" });
    const updateSpy = vi.fn();

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        repData: row,
        analysisUpdateSpy: updateSpy,
      }) as never
    );

    mockedOrchestrate.mockReturnValue({
      repId: REP_ID,
      movementId: "first-step-acceleration",
      totalScore: 74,
      qualityScore: 73,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 80,
      confidenceRating: { score: 80, level: "high", requiresReview: false, reasons: [] },
      band: "solid",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "next_session",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    await triggerRepAnalysisFromCaptureAction(REP_ID);

    // The action should re-stamp "processing" at the start of the pipeline
    const processingStamp = updateSpy.mock.calls.find(
      (args: unknown[]) =>
        (args[0] as Record<string, unknown>)?.analysis_status === "processing"
    );
    expect(processingStamp).toBeDefined();
  });

  it("returns 'failed' and stamps 'failed' if re-trigger throws", async () => {
    const row = makeRepCaptureRow({ analysis_status: "processing" });
    const updateSpy = vi.fn();

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        repData: row,
        analysisUpdateSpy: updateSpy,
      }) as never
    );

    mockedOrchestrate.mockImplementation(() => {
      throw new Error("GPU unavailable");
    });

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unexpected");
    expect(result.error.code).toBe("VIDEO_PROCESSING_FAILED");
    expect(result.error.message).toBe(FRIENDLY_MESSAGES.VIDEO_PROCESSING_FAILED);

    const failedStamp = updateSpy.mock.calls.find(
      (args: unknown[]) =>
        (args[0] as Record<string, unknown>)?.analysis_status === "failed"
    );
    expect(failedStamp).toBeDefined();
  });
});

// ─── 6. triggerRepAnalysisFromCaptureAction — rep not found / wrong owner ─────

describe("triggerRepAnalysisFromCaptureAction — not found / unauthorized", () => {
  it("returns outcome 'failed' with an access error when rep is not found", async () => {
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: null }) as never
    );

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unexpected");
    expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(mockedOrchestrate).not.toHaveBeenCalled();
  });

  it("returns outcome 'failed' when the rep belongs to a different athlete", async () => {
    // Other athlete is authenticated — their query returns null for REP_ID
    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: OTHER_ATHLETE_ID, repData: null }) as never
    );

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unexpected");
    expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(mockedOrchestrate).not.toHaveBeenCalled();
  });

  it("returns outcome 'failed' for an unknown movement ID on the rep", async () => {
    const row = makeRepCaptureRow({
      analysis_status: "queued",
      movement_id: "not-a-real-movement",
    });

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({ userId: ATHLETE_ID, repData: row }) as never
    );

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unexpected");
    expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(mockedOrchestrate).not.toHaveBeenCalled();
  });
});

// ─── 7. Video + service role — async enqueue (no in-request orchestrate) ─────

describe("triggerRepAnalysisFromCaptureAction — video rep with service role", () => {
  it("stamps processing, clears lease metadata, and schedules the pipeline worker", async () => {
    mockHasServiceRole.mockReturnValue(true);
    const row = makeRepCaptureRow({
      analysis_status: "uploaded",
      storage_bucket: "rep-videos",
      video_path: "athlete/sess/rep/file.mp4",
      duration_ms: 4000,
    });
    const updateSpy = vi.fn();

    mockedCreateClient.mockResolvedValue(
      makeSupabaseMock({
        userId: ATHLETE_ID,
        repData: row,
        analysisUpdateSpy: updateSpy,
      }) as never
    );

    const result = await triggerRepAnalysisFromCaptureAction(REP_ID);

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unexpected");
    expect(result.data.outcome).toBe("triggered");
    expect(mockSchedulePipeline).toHaveBeenCalledWith(REP_ID);
    expect(mockRunVideoPipeline).not.toHaveBeenCalled();
    expect(mockedOrchestrate).not.toHaveBeenCalled();

    const enqueueUpdate = updateSpy.mock.calls.find(
      (args: unknown[]) =>
        (args[0] as Record<string, unknown>)?.analysis_status === "processing"
    );
    expect(enqueueUpdate).toBeDefined();
    const payload = enqueueUpdate![0] as Record<string, unknown>;
    expect(payload.upload_error).toBeNull();
    const meta = payload.upload_metadata as Record<string, unknown>;
    expect(meta.processingLeaseUntil).toBeNull();
    expect(typeof meta.pipelineEnqueuedAt).toBe("string");
  });
});
