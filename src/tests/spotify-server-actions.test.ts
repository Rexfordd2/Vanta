import { describe, expect, it, vi, beforeEach } from "vitest";
import type { MusicTrackRecord } from "@/lib/supabase/types";

const mockCreateSupabase = vi.fn();
const mockSearchTracks = vi.fn();
const mockEnrich = vi.fn();
const mockCreateMusicTrack = vi.fn();

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: () => mockCreateSupabase(),
}));

vi.mock("@/lib/spotify/spotify-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/spotify/spotify-client")>(
    "@/lib/spotify/spotify-client"
  );
  return {
    ...actual,
    searchSpotifyTracks: (...args: unknown[]) => mockSearchTracks(...args),
  };
});

vi.mock("@/lib/spotify/spotify-bpm", () => ({
  enrichSpotifySearchResultsWithBpm: (...args: unknown[]) => mockEnrich(...args),
}));

vi.mock("@/lib/supabase/repositories/music-tracks", () => ({
  createMusicTrack: (...args: unknown[]) => mockCreateMusicTrack(...args),
}));

import {
  searchSpotifyTracksAction,
  importSpotifyTrackAction,
} from "@/app/app/actions";

const TRACK_ID = "6rqhFgwbK9XVGM28sp6Gxn";

function baseTrack() {
  return {
    trackId: TRACK_ID,
    providerTrackId: TRACK_ID,
    title: "Test Track",
    artist: "Artist" as string | null,
    externalUrl: `https://open.spotify.com/track/${TRACK_ID}`,
    spotifyUri: `spotify:track:${TRACK_ID}`,
    artworkUrl: null as string | null,
    durationMs: 180000,
    previewUrl: null as string | null,
    tempo: null as number | null,
    bpm: null as number | null,
    bpmSource: null as import("@/lib/spotify/spotify-types").SpotifyBpmSource | null,
    bpmUnavailableReason: null as string | null,
    bpmAlternates: [] as number[],
    explicit: false,
    popularity: 50,
    albumName: "Album" as string | null,
  };
}

describe("spotify server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateSupabase.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "athlete-actions-1",
              app_metadata: { role: "athlete" },
              user_metadata: { role: "athlete" },
            },
          },
          error: null,
        }),
      },
    });

    mockSearchTracks.mockResolvedValue({
      ok: true,
      tracks: [baseTrack()],
    });

    mockEnrich.mockResolvedValue(undefined);

    mockCreateMusicTrack.mockImplementation(
      async (_sb: unknown, _uid: unknown, normalized: { bpm: number | null }) => ({
        id: "mt-uuid-1",
        created_by: "athlete-actions-1",
        provider: "spotify",
        provider_track_id: TRACK_ID,
        title: "Test Track",
        artist: "Artist",
        bpm: normalized.bpm,
        duration_ms: 180000,
        artwork_url: null,
        embed_url: "https://open.spotify.com/embed/track/tid-sp",
        external_url: "https://open.spotify.com/track/tid-sp",
        storage_path: null,
        playback_type: "embed",
        rights_status: "restricted",
        license_label: null,
        license_url: null,
        movement_tags: [],
        mood_tags: [],
        visibility: "private",
        is_app_preset: false,
        raw_metadata: {},
        preview_url: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      })
    );
  });

  it("searchSpotifyTracksAction returns tracks on success", async () => {
    const res = await searchSpotifyTracksAction("squat");

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.tracks).toHaveLength(1);
    expect(res.data.tracks[0]?.title).toBe("Test Track");
    expect(mockSearchTracks).toHaveBeenCalledWith("squat");
    expect(mockEnrich).toHaveBeenCalledTimes(1);
  });

  it("searchSpotifyTracksAction exposes bpmLookupDegraded when enrich throws", async () => {
    mockEnrich.mockRejectedValueOnce(new Error("enrich exploded"));

    const res = await searchSpotifyTracksAction("bench");

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.bpmLookupDegraded).toBe(true);
    expect(res.data.tracks).toHaveLength(1);
  });

  it("importSpotifyTrackAction prefers manual BPM over automatic search BPM", async () => {
    const picked = baseTrack();
    picked.bpm = 130;
    picked.bpmSource = "spotify_audio_features";

    const res = await importSpotifyTrackAction({
      result: picked,
      bpm: 94,
      playbackMode: "embed",
    });

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.track.bpm).toBe(94);
    const [, , normalized] = mockCreateMusicTrack.mock.calls[0] ?? [];
    expect(normalized).toMatchObject({ bpm: 94 });
    expect(normalized.rawMetadata.spotify).toMatchObject({ bpm_source: "manual" });
  });

  it("importSpotifyTrackAction uses automatic BPM from search result when manual BPM is omitted", async () => {
    const picked = baseTrack();
    picked.bpm = 130;
    picked.bpmSource = "spotify_audio_features";

    const res = await importSpotifyTrackAction({
      result: picked,
      bpm: null,
      playbackMode: "embed",
    });

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.track.bpm).toBe(130);
    expect(mockCreateMusicTrack).toHaveBeenCalledTimes(1);
    const [, , normalized] = mockCreateMusicTrack.mock.calls[0] ?? [];
    expect(normalized).toMatchObject({ bpm: 130, provider: "spotify" });
  });
});
