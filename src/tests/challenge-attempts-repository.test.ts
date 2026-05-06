import { describe, expect, it } from "vitest";
import { listChallengeAttemptsForAthletes } from "@/lib/supabase/repositories/challenge-attempts";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

describe("challenge-attempts repository", () => {
  it("returns empty list when challenge_attempts table is missing", async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({
                data: null,
                error: { code: "42P01", message: 'relation "challenge_attempts" does not exist' },
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    const rows = await listChallengeAttemptsForAthletes(mockClient, ["athlete-1"]);
    expect(rows).toEqual([]);
  });

  it("returns rows when query succeeds", async () => {
    const mockRows = [
      {
        id: "attempt-1",
        athlete_id: "athlete-1",
        rep_analysis_id: null,
        challenge_slug: "tempo-squat",
        challenge_name: "Tempo Squat",
        exercise_type: "squat",
        target_bpm: 60,
        rhythm_score: 80,
        tempo_accuracy: 84,
        movement_score: 77,
        velocity_avg_mps: 0.8,
        fatigue_drop_percent: 10,
        source: "velocity",
        confidence: 0.8,
        raw_output: {},
        created_at: "2026-04-11T10:00:00.000Z",
        updated_at: "2026-04-11T10:00:00.000Z",
      },
    ];
    const mockClient = {
      from: () => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({
                data: mockRows,
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    const rows = await listChallengeAttemptsForAthletes(mockClient, ["athlete-1"]);
    expect(rows).toHaveLength(1);
    expect(rows[0].challenge_slug).toBe("tempo-squat");
  });
});

