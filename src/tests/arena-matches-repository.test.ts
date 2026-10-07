import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSoloArenaMatch,
  finalizeArenaMatchResult,
  previewArenaInvite,
  redeemArenaInvite,
} from "@/lib/supabase/repositories/arena-matches";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

const {
  insertMatch,
  insertPlayer,
  updateMatch,
  rpc,
} = vi.hoisted(() => ({
  insertMatch: vi.fn(),
  insertPlayer: vi.fn(),
  updateMatch: vi.fn(),
  rpc: vi.fn(),
}));

function chainInsert(fn: ReturnType<typeof vi.fn>) {
  return {
    insert: (payload: unknown) => {
      fn(payload);
      return {
        select: () => ({
          single: async () => ({ data: fn.mock.results.at(-1)?.value ?? payload, error: null }),
        }),
      };
    },
  };
}

describe("arena match repository", () => {
  const client = {
    from: (table: string) => {
      if (table === "arena_matches") {
        return {
          insert: (payload: Record<string, unknown>) => {
            const row = {
              id: "match-1",
              status: "draft",
              created_at: "2026-09-15T00:00:00.000Z",
              updated_at: "2026-09-15T00:00:00.000Z",
              starts_at: null,
              completed_at: null,
              event_id: null,
              room_id: null,
              visibility: "private",
              rules_version: "arena-rules-v1",
              scoring_version: "arena-scoring-v1",
              ...payload,
            };
            insertMatch(payload);
            return {
              select: () => ({
                single: async () => ({ data: row, error: null }),
              }),
            };
          },
          update: (payload: Record<string, unknown>) => {
            updateMatch(payload);
            return {
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({
                      data: {
                        id: "match-1",
                        game_slug: "just-lift",
                        match_type: "solo",
                        status: payload.status,
                        created_by: "athlete-1",
                        created_at: "2026-09-15T00:00:00.000Z",
                        updated_at: "2026-09-15T00:00:00.000Z",
                        starts_at: payload.starts_at ?? null,
                        completed_at: null,
                        visibility: "private",
                        event_id: null,
                        room_id: null,
                        rules_version: "arena-rules-v1",
                        scoring_version: "arena-scoring-v1",
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          },
        };
      }
      if (table === "arena_match_players") {
        return {
          insert: (payload: Record<string, unknown>) => {
            insertPlayer(payload);
            const row = {
              id: "player-1",
              join_status: "joined",
              seed_order: 1,
              final_score: null,
              final_rank: null,
              measurement_class: null,
              completed_at: null,
              created_at: "2026-09-15T00:00:00.000Z",
              updated_at: "2026-09-15T00:00:00.000Z",
              ...payload,
            };
            return {
              select: () => ({
                single: async () => ({ data: row, error: null }),
              }),
            };
          },
        };
      }
      return chainInsert(vi.fn());
    },
    rpc,
  } as unknown as SupabaseTypedClient;

  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it("creates a solo match as private then activates it", async () => {
    const { match, player } = await createSoloArenaMatch(client, {
      athleteId: "athlete-1",
      gameSlug: "just-lift",
    });
    expect(insertMatch).toHaveBeenCalledWith(
      expect.objectContaining({
        created_by: "athlete-1",
        game_slug: "just-lift",
        match_type: "solo",
        visibility: "private",
      })
    );
    expect(insertPlayer).toHaveBeenCalledWith(
      expect.objectContaining({
        match_id: "match-1",
        athlete_id: "athlete-1",
        join_status: "joined",
      })
    );
    expect(updateMatch).toHaveBeenCalledWith(
      expect.objectContaining({ status: "active" })
    );
    expect(match.status).toBe("active");
    expect(player.athlete_id).toBe("athlete-1");
  });

  it("refuses to finalize without a canonical attempt id", async () => {
    await expect(
      finalizeArenaMatchResult(client, {
        matchId: "match-1",
        challengeAttemptId: "",
      })
    ).rejects.toThrow(/attempt_required/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("calls the 2-argument trusted RPC with no client score", async () => {
    rpc.mockResolvedValueOnce({
      data: {
        id: "result-1",
        match_id: "match-1",
        athlete_id: "athlete-1",
        challenge_attempt_id: "att-1",
        rep_analysis_id: null,
        score: 82,
        measurement_class: "camera_estimated",
        scoring_version: "arena-scoring-v1",
        rules_version: "arena-rules-v1",
        comparable_key: "just-lift|arena-rules-v1|arena-scoring-v1|camera_estimated",
        leaderboard_eligible: true,
        completed_at: "2026-09-15T00:00:00.000Z",
        created_at: "2026-09-15T00:00:00.000Z",
        updated_at: "2026-09-15T00:00:00.000Z",
      },
      error: null,
    });
    const row = await finalizeArenaMatchResult(client, {
      matchId: "match-1",
      challengeAttemptId: "att-1",
    });
    expect(rpc).toHaveBeenCalledWith("arena_finalize_match_result", {
      p_match_id: "match-1",
      p_challenge_attempt_id: "att-1",
    });
    expect(rpc.mock.calls[0][1]).not.toHaveProperty("p_score");
    expect(row.score).toBe(82);
  });

  it("maps invite preview and redeem RPCs", async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          invite_id: "inv-1",
          match_id: "match-1",
          game_slug: "just-lift",
          match_type: "async_duel",
          match_status: "open",
          rules_version: "arena-rules-v1",
          scoring_version: "arena-scoring-v1",
          challenger_label: "Athlete",
          score_to_beat: 82,
          measurement_class: "camera_estimated",
          expires_at: "2026-09-22T00:00:00.000Z",
          invite_status: "pending",
          rules_snapshot: { gameSlug: "just-lift" },
        },
      ],
      error: null,
    });
    const preview = await previewArenaInvite(client, "a".repeat(64));
    expect(preview?.challengerLabel).toBe("Athlete");
    expect(preview?.scoreToBeat).toBe(82);

    rpc.mockResolvedValueOnce({ data: "replay", error: null });
    await expect(redeemArenaInvite(client, "a".repeat(64))).resolves.toBe("replay");
  });
});
