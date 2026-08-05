/**
 * Athlete history feed truthfulness.
 *
 * `/app/history` redirects to `/app/progress`, which renders this feed, so the
 * feed must never present a rep that has not been analyzed as a graded result.
 *
 * Covered here:
 *   1. A capture with no analysis row reports no score, no label, no coaching.
 *   2. An analysis with a real score reports that score and a derived band.
 *   3. An analysis whose score was never persisted reports no score.
 *   4. Confidence is only reported when a complete summary was persisted.
 *   5. Coach-review routing is reported from the analysis and capture status.
 *   6. repHistoryStatus keeps pending / failed / review distinct from graded.
 */

import { describe, expect, it, vi, beforeEach } from "vitest";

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

vi.mock("@/lib/supabase/repositories/missions", () => ({
  listAthleteMissions: vi.fn().mockResolvedValue([]),
  createMission: vi.fn(),
  updateMission: vi.fn(),
  createAchievement: vi.fn(),
  listAthleteAchievements: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/modules/achievements", () => ({ ACHIEVEMENTS: [] }));

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { listAthleteHistoryAction } from "@/app/app/actions";
import { repHistoryStatus } from "@/lib/analysis/rep-history-status";
import type { AnalysisStatus } from "@/lib/supabase/database.types";

const ATHLETE_ID = "athlete-uuid-001";

type CaptureRow = Record<string, unknown>;
type AnalysisRow = Record<string, unknown>;

function makeCapture(
  id: string,
  opts: { status?: AnalysisStatus; capturedAt?: string } = {}
): CaptureRow {
  return {
    id,
    session_id: "session-uuid-001",
    movement_id: "first-step-acceleration",
    captured_at: opts.capturedAt ?? "2026-08-01T10:00:00Z",
    analysis_status: opts.status ?? "completed",
    upload_metadata: { source: "upload", exerciseType: "squat" },
    video_path: null,
    storage_bucket: null,
  };
}

/**
 * listAthleteHistoryAction runs two reads:
 *   rep_captures → select().eq().order().limit()
 *   rep_analyses → select().in()
 */
function mockSupabase(captures: CaptureRow[], analyses: AnalysisRow[]) {
  const captureChain = {
    select: () => captureChain,
    eq: () => captureChain,
    order: () => captureChain,
    limit: async () => ({ data: captures, error: null }),
  };
  const analysisChain = {
    select: () => analysisChain,
    in: async () => ({ data: analyses, error: null }),
  };

  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: ATHLETE_ID } },
        error: null,
      }),
    },
    from: vi.fn().mockImplementation((table: string) =>
      table === "rep_captures" ? captureChain : analysisChain
    ),
  };
}

function useSupabase(captures: CaptureRow[], analyses: AnalysisRow[]) {
  vi.mocked(createSupabaseServerComponentClient).mockResolvedValue(
    mockSupabase(captures, analyses) as never
  );
}

describe("listAthleteHistoryAction — no invented analysis values", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reports no score for a capture that has no analysis yet", async () => {
    useSupabase([makeCapture("rep-1", { status: "processing" })], []);

    const [item] = await listAthleteHistoryAction();

    expect(item.movementScore).toBeNull();
    expect(item.movementScoreLabel).toBeNull();
    expect(item.confidenceLevel).toBeNull();
    expect(item.coachingSummary).toBeNull();
    expect(item.coachingTopPriority).toBeNull();
    expect(item.coachingNextSessionFocus).toBeNull();
    expect(item.analysisStatus).toBe("processing");
  });

  it("reports no score for a capture whose upload failed", async () => {
    useSupabase([makeCapture("rep-1", { status: "failed" })], []);

    const [item] = await listAthleteHistoryAction();

    expect(item.movementScore).toBeNull();
    expect(item.movementScoreLabel).toBeNull();
  });

  it("reports the persisted score and a band label derived from it", async () => {
    useSupabase(
      [makeCapture("rep-1", { status: "completed" })],
      [
        {
          rep_capture_id: "rep-1",
          primary_score: 84,
          analyzed_at: "2026-08-01T10:05:00Z",
          raw_output: {},
          confidence_summary: { level: "high", score: 88, requiresReview: false },
          manual_review_required: false,
        },
      ]
    );

    const [item] = await listAthleteHistoryAction();

    expect(item.movementScore).toBe(84);
    expect(item.movementScoreLabel).toBe("Strong");
    expect(item.confidenceLevel).toBe("high");
    expect(item.requiresCoachReview).toBe(false);
  });

  it("prefers the persisted movementScore object when present", async () => {
    useSupabase(
      [makeCapture("rep-1")],
      [
        {
          rep_capture_id: "rep-1",
          primary_score: 70,
          analyzed_at: "2026-08-01T10:05:00Z",
          raw_output: { movementScore: { total: 91, label: "Elite" } },
          confidence_summary: {},
          manual_review_required: false,
        },
      ]
    );

    const [item] = await listAthleteHistoryAction();

    expect(item.movementScore).toBe(91);
    expect(item.movementScoreLabel).toBe("Elite");
  });

  it("reports no score when an analysis row never stored one", async () => {
    useSupabase(
      [makeCapture("rep-1", { status: "needs_review" })],
      [
        {
          rep_capture_id: "rep-1",
          primary_score: null,
          analyzed_at: "2026-08-01T10:05:00Z",
          raw_output: {},
          confidence_summary: {},
          manual_review_required: true,
        },
      ]
    );

    const [item] = await listAthleteHistoryAction();

    expect(item.movementScore).toBeNull();
    expect(item.movementScoreLabel).toBeNull();
    expect(item.requiresCoachReview).toBe(true);
  });

  it("ignores an incomplete confidence summary rather than guessing a level", async () => {
    useSupabase(
      [makeCapture("rep-1")],
      [
        {
          rep_capture_id: "rep-1",
          primary_score: 75,
          analyzed_at: "2026-08-01T10:05:00Z",
          raw_output: {},
          confidence_summary: { level: "medium" },
          manual_review_required: false,
        },
      ]
    );

    const [item] = await listAthleteHistoryAction();

    expect(item.confidenceLevel).toBeNull();
  });

  it("flags coach review from the capture status even without the analysis flag", async () => {
    useSupabase(
      [makeCapture("rep-1", { status: "needs_review" })],
      [
        {
          rep_capture_id: "rep-1",
          primary_score: 62,
          analyzed_at: "2026-08-01T10:05:00Z",
          raw_output: {},
          confidence_summary: { level: "low", score: 40, requiresReview: true },
          manual_review_required: false,
        },
      ]
    );

    const [item] = await listAthleteHistoryAction();

    expect(item.requiresCoachReview).toBe(true);
    expect(item.confidenceLevel).toBe("low");
    expect(item.movementScore).toBe(62);
  });

  it("returns an empty feed when the athlete has no captures", async () => {
    useSupabase([], []);
    await expect(listAthleteHistoryAction()).resolves.toEqual([]);
  });
});

describe("repHistoryStatus", () => {
  it("marks a failed rep as failed and never scoreable", () => {
    for (const status of ["failed", "grading_failed"] as const) {
      const result = repHistoryStatus({
        analysisStatus: status,
        hasScore: true,
        requiresCoachReview: false,
      });
      expect(result.tone).toBe("failed");
      expect(result.showsScore).toBe(false);
      expect(result.label).toBe("Analysis failed");
    }
  });

  it("marks in-flight reps as processing without a score", () => {
    for (const status of [
      "uploaded",
      "queued",
      "processing",
      "processed",
      "grading",
    ] as const) {
      const result = repHistoryStatus({
        analysisStatus: status,
        hasScore: false,
        requiresCoachReview: false,
      });
      expect(result.tone).toBe("pending");
      expect(result.showsScore).toBe(false);
      expect(result.label).toBe("Processing");
    }
  });

  it("surfaces coach review while still allowing a stored score", () => {
    const result = repHistoryStatus({
      analysisStatus: "needs_review",
      hasScore: true,
      requiresCoachReview: true,
    });
    expect(result.tone).toBe("review");
    expect(result.label).toBe("Needs coach review");
    expect(result.showsScore).toBe(true);
  });

  it("reports a graded rep only when a score exists", () => {
    expect(
      repHistoryStatus({
        analysisStatus: "completed",
        hasScore: true,
        requiresCoachReview: false,
      })
    ).toEqual({ label: "Graded", tone: "ready", showsScore: true });

    const unscored = repHistoryStatus({
      analysisStatus: "completed",
      hasScore: false,
      requiresCoachReview: false,
    });
    expect(unscored.showsScore).toBe(false);
    expect(unscored.label).toBe("No score recorded");
  });
});
