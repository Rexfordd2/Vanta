import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockAuthGetUser = vi.fn();
const mockWriteRepAnalysis = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(() => ({
    auth: {
      getUser: mockAuthGetUser,
    },
    from: vi.fn(() => ({
      update: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ error: null })),
      })),
    })),
  })),
}));

vi.mock("@/lib/supabase/repositories/sessions", () => ({
  writeRepAnalysis: (...args: unknown[]) => mockWriteRepAnalysis(...args),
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
      data: { user: { id: "user-1" } },
      error: null,
    });
    mockWriteRepAnalysis.mockResolvedValue({
      analysis: { id: "analysis-success-1" },
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
    });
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
    expect(JSON.stringify(json)).not.toMatch(/at\s+\w+\.\w+/);
    expect(json.stack).toBeUndefined();
  });
});

describe("POST /api/analyze — failure envelope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
    mockWriteRepAnalysis.mockResolvedValue({
      analysis: { id: "analysis-1" },
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
    });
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
});
