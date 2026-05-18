import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpotifyServerConfig } from "@/lib/spotify/spotify-config";
import type { SpotifyTrackSearchResult } from "@/lib/spotify/spotify-types";

const mockGetBatch = vi.fn();
const mockUpsert = vi.fn();
const mockCommunity = vi.fn();

vi.mock("@/lib/supabase/repositories/spotify-track-bpm-cache", () => ({
  getSpotifyTrackBpmCacheBatch: (...a: unknown[]) => mockGetBatch(...a),
  upsertSpotifyTrackBpmCache: (...a: unknown[]) => mockUpsert(...a),
  getCommunitySpotifyBpmFromMusicTracks: (...a: unknown[]) => mockCommunity(...a),
}));

import { enrichSpotifySearchResultsWithBpm, getTrackBpm } from "@/lib/spotify/spotify-bpm";

const cfg: SpotifyServerConfig = {
  clientId: "cid",
  clientSecret: "sec",
  redirectUri: null,
  apiBaseUrl: "https://api.spotify.com",
  tokenUrl: "https://accounts.spotify.com/api/token",
  market: null,
};

function baseTrack(id: string): SpotifyTrackSearchResult {
  return {
    trackId: id,
    providerTrackId: id,
    title: "Lift",
    artist: null,
    externalUrl: `https://open.spotify.com/track/${id}`,
    spotifyUri: `spotify:track:${id}`,
    artworkUrl: null,
    durationMs: 180000,
    previewUrl: null,
    tempo: null,
    bpm: null,
    bpmSource: null,
    bpmUnavailableReason: null,
    bpmAlternates: [],
  };
}

describe("spotify-bpm", () => {
  beforeEach(() => {
    mockGetBatch.mockReset();
    mockUpsert.mockReset();
    mockCommunity.mockReset();
    mockGetBatch.mockResolvedValue(new Map());
    mockUpsert.mockResolvedValue(undefined);
    mockCommunity.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses Spotify tempo when audio-features returns 200", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/audio-features")) {
        return new Response(
          JSON.stringify({
            audio_features: [{ id: "tid", tempo: 128.7 }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [baseTrack("tid")];
    await enrichSpotifySearchResultsWithBpm(tracks, {
      cfg,
      supabaseAdmin: {} as never,
    });

    expect(tracks[0]?.bpm).toBe(128.7);
    expect(tracks[0]?.bpmSource).toBe("spotify_audio_features");
    expect(mockUpsert).toHaveBeenCalled();
  });

  it("survives Spotify 403 on audio-features (no BPM, reason set)", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tok2", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/audio-features")) {
        return new Response(
          JSON.stringify({
            error: { status: 403, message: "Insufficient client scope / deprecated" },
          }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [baseTrack("tid2")];
    await enrichSpotifySearchResultsWithBpm(tracks, {
      cfg,
      supabaseAdmin: {} as never,
    });

    expect(tracks[0]?.bpm).toBeNull();
    expect(tracks[0]?.bpmUnavailableReason ?? "").toMatch(/spotify_audio_features/);
  });

  it("prefers cached BPM without calling audio-features", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    mockGetBatch.mockResolvedValue(
      new Map([
        [
          "tid3",
          {
            track_id: "tid3",
            bpm: 99,
            source: "spotify_audio_features",
            updated_at: "2026-01-01T00:00:00Z",
          },
        ],
      ])
    );

    const tracks = [baseTrack("tid3")];
    await enrichSpotifySearchResultsWithBpm(tracks, {
      cfg,
      supabaseAdmin: {} as never,
    });

    expect(tracks[0]?.bpm).toBe(99);
    expect(tracks[0]?.bpmSource).toBe("cached");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects out-of-band Spotify tempo and preserves rejection reason", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tok3", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/audio-features")) {
        return new Response(
          JSON.stringify({
            audio_features: [{ id: "tid4", tempo: 32 }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [baseTrack("tid4")];
    await enrichSpotifySearchResultsWithBpm(tracks, {
      cfg,
      supabaseAdmin: {} as never,
    });

    expect(tracks[0]?.bpm).toBeNull();
    expect(tracks[0]?.bpmUnavailableReason).toBe("tempo_outside_trusted_range");
  });

  it("uses community BPM when audio-features has no usable tempo but admin resolves one", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tokcf", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/audio-features")) {
        return new Response(
          JSON.stringify({
            audio_features: [{ id: "tidcf", tempo: null }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    mockCommunity.mockResolvedValueOnce(117);

    const tracks = [baseTrack("tidcf")];
    await enrichSpotifySearchResultsWithBpm(tracks, {
      cfg,
      supabaseAdmin: {} as never,
    });

    expect(tracks[0]?.bpm).toBe(117);
    expect(tracks[0]?.bpmSource).toBe("fallback");
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        trackId: "tidcf",
        bpm: 117,
        source: "fallback",
      })
    );
  });

  it("getTrackBpm exposes beat interval for a resolved tempo", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tok4", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/audio-features")) {
        return new Response(
          JSON.stringify({
            audio_features: [{ id: "tid5", tempo: 60 }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const out = await getTrackBpm("tid5", { cfg, supabaseAdmin: {} as never });
    expect(out.bpm).toBe(60);
    expect(out.beatIntervalMs).toBe(1000);
  });
});
