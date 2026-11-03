import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const AUTH_USER_ID = "550e8400-e29b-41d4-a716-446655440003";
const mockAuthGetUser = vi.fn();
const mockWriteRepAnalysis = vi.fn();
const mockRepLookupRow = vi.fn();
const mockRepLookupError = vi.fn();
const mockRepUpdate = vi.fn();
const mockRepUpdateEq = vi.fn();
const mockRepUpdateEqAthlete = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(() => ({
    auth: {
      getUser: mockAuthGetUser,
    },
    from: vi.fn((table: string) => {
      if (table === "rep_analyses" || table === "coach_reviews") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: null, error: null })),
              })),
              maybeSingle: vi.fn(async () => ({ data: null, error: null })),
            })),
          })),
        };
      }

      if (table !== "rep_captures") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: null, error: null })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ error: null })),
          })),
        };
      }

      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: await mockRepLookupRow(),
                error: await mockRepLookupError(),
              })),
            })),
            maybeSingle: vi.fn(async () => ({
              data: await mockRepLookupRow(),
              error: await mockRepLookupError(),
            })),
          })),
        })),
        update: (...args: unknown[]) => {
          mockRepUpdate(...args);
          return {
            eq: (...eqArgs: unknown[]) => {
              mockRepUpdateEq(...eqArgs);
              return {
                eq: (...athleteEqArgs: unknown[]) => {
                  mockRepUpdateEqAthlete(...athleteEqArgs);
                  return Promise.resolve({ error: null });
                },
              };
            },
          };
        },
      };
    }),
  })),
}));

vi.mock("@/lib/supabase/repositories/sessions", () => ({
  writeRepAnalysis: (...args: unknown[]) => mockWriteRepAnalysis(...args),
}));

vi.mock("@/lib/supabase/server-writer", () => ({
  getServerScoreWriter: (fallback: unknown) => fallback,
}));

vi.mock("@/lib/rep-analysis/video-grade-for-result", () => ({
  computeVideoGradeForRepCapture: vi.fn().mockResolvedValue({
    version: 1,
    sufficient: false,
    insufficientReasons: [],
    movement_quality_score: null,
    joint_alignment_score: null,
    velocity_score: null,
    tempo_sync_score: null,
    rep_consistency_score: null,
    overall_score: null,
    weightsUsed: {},
    normalizedWeights: {},
    coaching_tips: [],
    strengths: [],
    improvements: [],
  }),
}));

vi.mock("@/lib/supabase/repositories/analysis-mapper", () => ({
  mapScoringResultToWritePayload: vi.fn().mockReturnValue({
    analysis: { primary_score: 1, rep_band: "developing", status: "completed" },
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
  }),
}));

vi.mock("@/modules/analysis-adapters/analysis-orchestrator", () => ({
  orchestrateAnalysis: vi.fn().mockReturnValue({
    repId: "rep",
    movementId: "first-step-acceleration",
    totalScore: 50,
    qualityScore: 50,
    outputScore: null,
    consistencyScore: null,
    confidenceScore: 60,
    confidenceRating: { score: 60, level: "medium", requiresReview: false, reasons: [] },
    band: "developing",
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
    primaryFault: null,
    primaryCue: null,
    nextAction: "retry",
    provider: "production",
    adapterId: "production-v1",
    analyzedAt: new Date().toISOString(),
    notes: [],
    publishedToAthlete: true,
  }),
}));

vi.mock("@/modules/scoring-models", () => ({
  getScoringModel: vi.fn().mockReturnValue({ id: "fsa-v2" }),
}));

import { POST } from "@/app/api/analyze/route";

describe("POST /api/analyze — success path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthGetUser.mockResolvedValue({
      data: { user: { id: AUTH_USER_ID } },
      error: null,
    });
    mockWriteRepAnalysis.mockResolvedValue({
      analysis: { id: "analysis-success-1" },
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
    });
    mockRepLookupRow.mockResolvedValue({
      id: "550e8400-e29b-41d4-a716-446655440001",
      athlete_id: AUTH_USER_ID,
      session_id: "550e8400-e29b-41d4-a716-446655440002",
      movement_id: "first-step-acceleration",
      analysis_status: "queued",
    });
    mockRepLookupError.mockResolvedValue(null);
  });

  const validPayload = () => ({
    repCaptureId: "550e8400-e29b-41d4-a716-446655440001",
    sessionId: "550e8400-e29b-41d4-a716-446655440002",
    athleteId: "550e8400-e29b-41d4-a716-446655440003",
    movementId: "first-step-acceleration" as const,
  });

  it("returns persisted result envelope and invokes writeRepAnalysis", async () => {
    const req = new NextRequest("http://localhost/api/analyze", {
      method: "POST",
      headers: { Authorization: "Bearer real-token" },
      body: JSON.stringify(validPayload()),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data?.repAnalysisId).toBe("analysis-success-1");
    expect(json.data?.result).toMatchObject({
      movementId: "first-step-acceleration",
      totalScore: 50,
    });
    expect(mockWriteRepAnalysis).toHaveBeenCalledTimes(1);
    expect(mockRepUpdateEqAthlete).toHaveBeenCalledWith("athlete_id", AUTH_USER_ID);
    expect(JSON.stringify(json)).not.toMatch(/at\s+\w+\.\w+/);
    expect(json.stack).toBeUndefined();
  });
});

describe("POST /api/analyze — failure envelope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthGetUser.mockResolvedValue({
      data: { user: { id: AUTH_USER_ID } },
      error: null,
    });
    mockWriteRepAnalysis.mockResolvedValue({
      analysis: { id: "analysis-1" },
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
    });
    mockRepLookupRow.mockResolvedValue({
      id: "550e8400-e29b-41d4-a716-446655440001",
      athlete_id: AUTH_USER_ID,
      session_id: "550e8400-e29b-41d4-a716-446655440002",
      movement_id: "first-step-acceleration",
      analysis_status: "queued",
    });
    mockRepLookupError.mockResolvedValue(null);
  });

  it("returns UNAUTHORIZED when Authorization header is missing", async () => {
    const req = new NextRequest("http://localhost/api/analyze", {
      method: "POST",
      body: JSON.stringify({
        repCaptureId: "550e8400-e29b-41d4-a716-446655440001",
        sessionId: "550e8400-e29b-41d4-a716-446655440002",
        athleteId: "550e8400-e29b-41d4-a716-446655440003",
        movementId: "first-step-acceleration",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("UNAUTHORIZED");
    expect(json.error.message).toBeTruthy();
    expect(json.stack).toBeUndefined();
  });

  it("returns VALIDATION_ERROR on schema failure without leaking stack traces", async () => {
    const req = new NextRequest("http://localhost/api/analyze", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        repCaptureId: "not-a-uuid",
        sessionId: "550e8400-e29b-41d4-a716-446655440002",
        athleteId: "550e8400-e29b-41d4-a716-446655440003",
        movementId: "first-step-acceleration",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(JSON.stringify(json)).not.toMatch(/at\s+\w+\.\w+/);
  });

  it("returns VIDEO_DB_RECORD_FAILED when persistence throws", async () => {
    mockWriteRepAnalysis.mockRejectedValueOnce(new Error("secret_db_detail_xyz"));

    const req = new NextRequest("http://localhost/api/analyze", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        repCaptureId: "550e8400-e29b-41d4-a716-446655440001",
        sessionId: "550e8400-e29b-41d4-a716-446655440002",
        athleteId: "550e8400-e29b-41d4-a716-446655440003",
        movementId: "first-step-acceleration",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("VIDEO_DB_RECORD_FAILED");
    expect(json.error.message).not.toMatch(/secret_db_detail_xyz/);
    expect(JSON.stringify(json)).not.toMatch(/secret_db_detail_xyz/);
  });

  it("returns UNAUTHORIZED when rep capture is not owned by authenticated user", async () => {
    mockRepLookupRow.mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost/api/analyze", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        repCaptureId: "550e8400-e29b-41d4-a716-446655440001",
        sessionId: "550e8400-e29b-41d4-a716-446655440002",
        athleteId: "550e8400-e29b-41d4-a716-446655440004",
        movementId: "first-step-acceleration",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("UNAUTHORIZED");
  });

  it("returns VALIDATION_ERROR when payload athleteId doesn't match auth user", async () => {
    const req = new NextRequest("http://localhost/api/analyze", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        repCaptureId: "550e8400-e29b-41d4-a716-446655440001",
        sessionId: "550e8400-e29b-41d4-a716-446655440002",
        athleteId: "550e8400-e29b-41d4-a716-446655440004",
        movementId: "first-step-acceleration",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("VALIDATION_ERROR");
  });
});
