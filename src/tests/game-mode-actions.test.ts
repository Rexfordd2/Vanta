import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, mockChallengeAttemptRow, mockRepCaptureRow, mockChallengeAttemptUpdate } =
  vi.hoisted(() => ({
    mockGetUser: vi.fn(),
    mockChallengeAttemptRow: vi.fn(),
    mockRepCaptureRow: vi.fn(),
    mockChallengeAttemptUpdate: vi.fn(),
  }));

vi.mock("@/app/app/actions", () => ({
  getTrainingGameScoreForAthleteAction: vi.fn(),
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: (table: string) => {
      if (table === "challenge_attempts") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: await mockChallengeAttemptRow() })),
              })),
            })),
          })),
          update: (...args: unknown[]) => {
            mockChallengeAttemptUpdate(...args);
            return {
              eq: vi.fn(() => ({
                eq: vi.fn(async () => ({ error: null })),
              })),
            };
          },
        };
      }
      if (table === "rep_captures") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: await mockRepCaptureRow() })),
              })),
            })),
          })),
        };
      }
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: null })),
            })),
          })),
        })),
      };
    },
  })),
}));

import {
  attachTrainingGameAttemptToRepAction,
  getTrainingGameAttemptAction,
} from "@/app/app/game-mode-actions";

describe("game mode actions ownership checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "athlete-1" } },
      error: null,
    });
  });

  it("returns null when attempt is not owned", async () => {
    mockChallengeAttemptRow.mockResolvedValueOnce(null);
    const out = await getTrainingGameAttemptAction("attempt-1");
    expect(out).toBeNull();
  });

  it("rejects attach when rep is not owned by user", async () => {
    mockChallengeAttemptRow.mockResolvedValueOnce({
      id: "attempt-1",
      athlete_id: "athlete-1",
      rep_analysis_id: null,
      challenge_slug: "just-lift:just-lift-squat-tempo-control",
      challenge_name: "Squat Tempo Control",
      exercise_type: "squat",
      target_bpm: 60,
      rhythm_score: null,
      tempo_accuracy: null,
      movement_score: null,
      velocity_avg_mps: null,
      source: "heuristic",
      confidence: 0,
      raw_output: {
        schema: "training_game_attempt_v1",
        modeId: "just-lift",
        challengeId: "just-lift-squat-tempo-control",
        status: "capturing",
      },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    mockRepCaptureRow.mockResolvedValueOnce(null);
    const out = await attachTrainingGameAttemptToRepAction({
      attemptId: "attempt-1",
      repCaptureId: "rep-1",
    });
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error("Expected failure");
    expect(out.error).toContain("Rep does not belong");
    expect(mockChallengeAttemptUpdate).not.toHaveBeenCalled();
  });
});
