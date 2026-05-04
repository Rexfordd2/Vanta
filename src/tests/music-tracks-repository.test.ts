import { describe, expect, it } from "vitest";
import {
  createMusicTrack,
  listAppPresetTracks,
  listMyMusicTracks,
  listMusicTracksForUser,
} from "@/lib/supabase/repositories/music-tracks";
import type { NormalizedMusicTrack } from "@/lib/music/music-track-types";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

const sampleNormalized: NormalizedMusicTrack = {
  provider: "manual",
  providerTrackId: null,
  title: "Test",
  artist: null,
  bpm: 90,
  durationMs: null,
  artworkUrl: null,
  previewUrl: null,
  embedUrl: null,
  externalUrl: null,
  storagePath: null,
  playbackType: "none",
  rightsStatus: "user_provided",
  licenseLabel: null,
  licenseUrl: null,
  movementTags: [],
  moodTags: [],
  visibility: "private",
  rawMetadata: {},
};

describe("music-tracks repository", () => {
  it("returns empty list when music_tracks table is missing (listMusicTracksForUser)", async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          order: async () => ({
            data: null,
            error: { code: "42P01", message: 'relation "music_tracks" does not exist' },
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    const rows = await listMusicTracksForUser(mockClient);
    expect(rows).toEqual([]);
  });

  it("returns empty for listMyMusicTracks when table missing", async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              order: async () => ({
                data: null,
                error: { code: "42P01", message: 'relation "music_tracks" does not exist' },
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    const rows = await listMyMusicTracks(mockClient, "user-1");
    expect(rows).toEqual([]);
  });

  it("createMusicTrack throws friendly message when table missing", async () => {
    const mockClient = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: { code: "42P01", message: 'relation "music_tracks" does not exist' },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    await expect(
      createMusicTrack(mockClient, "user-1", sampleNormalized)
    ).rejects.toThrow("not available");
  });

  it("listAppPresetTracks returns rows on success", async () => {
    const mockRow = {
      id: "preset-1",
      created_by: null,
      provider: "app_preset" as const,
      provider_track_id: null,
      title: "Pocket 88",
      artist: "Vanta",
      bpm: 88,
      duration_ms: null,
      artwork_url: null,
      preview_url: null,
      embed_url: null,
      external_url: null,
      storage_path: null,
      playback_type: "none" as const,
      rights_status: "app_owned" as const,
      license_label: null,
      license_url: null,
      movement_tags: [],
      mood_tags: [],
      visibility: "app" as const,
      is_app_preset: true,
      raw_metadata: {},
      created_at: "2026-05-03T10:00:00.000Z",
      updated_at: "2026-05-03T10:00:00.000Z",
    };
    const mockClient = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: async () => ({
              data: [mockRow],
              error: null,
            }),
          }),
        }),
      }),
    } as unknown as SupabaseTypedClient;

    const rows = await listAppPresetTracks(mockClient);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Pocket 88");
  });
});
