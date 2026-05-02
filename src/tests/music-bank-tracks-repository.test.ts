import { describe, expect, it } from "vitest";
import { listActiveMusicBankTracks } from "@/lib/supabase/repositories/music-bank-tracks";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

describe("music-bank-tracks repository", () => {
  it("returns empty list when music_bank_tracks table is missing", async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          order: () => ({
            order: async () => ({
              data: null,
              error: { code: "42P01", message: 'relation "music_bank_tracks" does not exist' },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    const rows = await listActiveMusicBankTracks(mockClient);
    expect(rows).toEqual([]);
  });

  it("returns rows when query succeeds", async () => {
    const mockRows = [
      {
        id: "track-1",
        slug: "bank-pocket-88",
        title: "Pocket 88",
        artist_credit: "Vanta Music Bank",
        source: "manual" as const,
        external_ref: null,
        audio_url: null,
        bpm: 88,
        duration_ms: null,
        sort_order: 10,
        is_active: true,
        metadata: {},
        created_at: "2026-05-02T10:00:00.000Z",
        updated_at: "2026-05-02T10:00:00.000Z",
      },
    ];
    const mockClient = {
      from: () => ({
        select: () => ({
          order: () => ({
            order: async () => ({
              data: mockRows,
              error: null,
            }),
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    const rows = await listActiveMusicBankTracks(mockClient);
    expect(rows).toHaveLength(1);
    expect(rows[0].slug).toBe("bank-pocket-88");
  });
});
