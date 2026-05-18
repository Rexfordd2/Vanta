import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeMusicTrackInput } from "@/lib/music/music-track-validation";
import {
  buildSpotifyEmbedUrl,
  importSpotifyTrack,
  normalizeSpotifyTrack,
  searchSpotifyTracks,
} from "@/lib/spotify/spotify-client";
import * as spotifyConfig from "@/lib/spotify/spotify-config";

describe("spotify-client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("normalizeSpotifyTrack maps preview_url, URI fields, and initial BPM state", () => {
    const n = normalizeSpotifyTrack({
      id: "6rqhFgwbK9XVGM28sp6Gxn",
      name: " Test ",
      preview_url: "https://p.scdn.co/mp3-preview/fake",
      duration_ms: 200000,
      explicit: false,
      popularity: 80,
      album: {
        name: "Album",
        images: [{ url: "https://i.scdn.co/image/small", width: 64 }],
      },
      artists: [{ name: "Artist One" }, { name: "Artist Two" }],
      external_urls: {
        spotify: "https://open.spotify.com/track/6rqhFgwbK9XVGM28sp6Gxn",
      },
    });
    expect(n).not.toBeNull();
    expect(n?.providerTrackId).toBe("6rqhFgwbK9XVGM28sp6Gxn");
    expect(n?.trackId).toBe("6rqhFgwbK9XVGM28sp6Gxn");
    expect(n?.spotifyUri).toBe("spotify:track:6rqhFgwbK9XVGM28sp6Gxn");
    expect(n?.title).toBe("Test");
    expect(n?.artist).toBe("Artist One, Artist Two");
    expect(n?.externalUrl).toContain("open.spotify.com/track/");
    expect(n?.durationMs).toBe(200000);
    expect(n?.albumName).toBe("Album");
    expect(n?.previewUrl).toBe("https://p.scdn.co/mp3-preview/fake");
    expect(n?.tempo).toBeNull();
    expect(n?.bpm).toBeNull();
    expect(n?.bpmAlternates).toEqual([]);
  });

  it("normalizeSpotifyTrack rejects non-Spotify external URLs", () => {
    expect(
      normalizeSpotifyTrack({
        id: "abc",
        name: "x",
        external_urls: { spotify: "https://evil.com/track/abc" },
      })
    ).toBeNull();
  });

  it("normalizeSpotifyTrack canonicalizes locale open.spotify.com track URLs", () => {
    const n = normalizeSpotifyTrack({
      id: "6rqhFgwbK9XVGM28sp6Gxn",
      name: "Locale Track",
      external_urls: {
        spotify: "https://open.spotify.com/intl-de/track/6rqhFgwbK9XVGM28sp6Gxn",
      },
    });
    expect(n).not.toBeNull();
    expect(n?.externalUrl).toBe("https://open.spotify.com/track/6rqhFgwbK9XVGM28sp6Gxn");
  });

  it("buildSpotifyEmbedUrl builds open.spotify.com embed path", () => {
    const embed = buildSpotifyEmbedUrl("6rqhFgwbK9XVGM28sp6Gxn");
    expect(embed).toBe("https://open.spotify.com/embed/track/6rqhFgwbK9XVGM28sp6Gxn");
  });

  it("buildSpotifyEmbedUrl rejects invalid ids", () => {
    expect(() => buildSpotifyEmbedUrl("bad id")).toThrow("Invalid Spotify track id.");
  });

  it("importSpotifyTrack stores restricted private metadata without preview URL", () => {
    const row = importSpotifyTrack({
      providerTrackId: "6rqhFgwbK9XVGM28sp6Gxn",
      title: "Track",
      artist: "Artist",
      externalUrl: "https://open.spotify.com/track/6rqhFgwbK9XVGM28sp6Gxn",
      artworkUrl: "https://i.scdn.co/image/x",
      durationMs: 60000,
      bpm: 120,
      playbackMode: "embed",
      explicit: true,
      popularity: 50,
      albumName: "LP",
      bpmSource: "spotify_audio_features",
    });
    expect(row.provider).toBe("spotify");
    expect(row.rightsStatus).toBe("restricted");
    expect(row.visibility).toBe("private");
    expect(row.playbackType).toBe("embed");
    expect(row.previewUrl).toBeNull();
    expect(row.storagePath).toBeNull();
    expect(row.externalUrl).toContain("open.spotify.com/track/");
    expect(row.embedUrl).toContain("open.spotify.com/embed/track/");
    expect(row.rawMetadata.spotify).toMatchObject({
      provider_track_id: "6rqhFgwbK9XVGM28sp6Gxn",
      explicit: true,
      popularity: 50,
      bpm_source: "spotify_audio_features",
    });
    expect(row.rawMetadata.album).toEqual({ name: "LP" });
    expect(JSON.stringify(row.rawMetadata).toLowerCase()).not.toContain("preview");
  });

  it("importSpotifyTrack external mode skips embed URL", () => {
    const row = importSpotifyTrack({
      providerTrackId: "abc",
      title: "Track",
      artist: null,
      externalUrl: "https://open.spotify.com/track/abc",
      artworkUrl: null,
      durationMs: null,
      bpm: null,
      playbackMode: "external",
    });
    expect(row.playbackType).toBe("external");
    expect(row.embedUrl).toBeNull();
  });

  it("normalized spotify row never stores preview from API noise", () => {
    const normalized = normalizeMusicTrackInput({
      provider: "spotify",
      title: "t",
      providerTrackId: "abc",
      externalUrl: "https://open.spotify.com/track/abc",
      previewUrl: "https://p.scdn.co/mp3-preview/x",
      playbackType: "external",
    });
    expect(normalized.previewUrl).toBeNull();
  });

  it("searchSpotifyTracks returns not_configured without credentials", async () => {
    vi.spyOn(spotifyConfig, "getSpotifyServerConfigOrNull").mockReturnValue(null);
    const out = await searchSpotifyTracks("beat");
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.code).toBe("not_configured");
    }
  });

  it("token request uses Basic auth and omits client_secret from body", async () => {
    vi.resetModules();
    const fetchMock = vi.fn().mockImplementation(async (url: string, _init?: RequestInit) => {
      const u = url.toString();
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/search")) {
        return new Response(JSON.stringify({ tracks: { items: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const cfgMod = await import("@/lib/spotify/spotify-config");
    vi.spyOn(cfgMod, "getSpotifyServerConfigOrNull").mockReturnValue({
      clientId: "cid",
      clientSecret: "csecret",
      redirectUri: null,
      apiBaseUrl: "https://api.spotify.com",
      tokenUrl: "https://accounts.spotify.com/api/token",
      market: null,
    });

    const clientMod = await import("@/lib/spotify/spotify-client");
    const out = await clientMod.searchSpotifyTracks("workout");
    expect(out.ok).toBe(true);

    expect(fetchMock).toHaveBeenCalled();
    const tokenCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/api/token"));
    expect(tokenCall).toBeDefined();
    const [, tokenInit] = tokenCall!;
    expect(tokenInit?.method).toBe("POST");
    const headers = tokenInit?.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Basic /);
    const body = tokenInit?.body as URLSearchParams;
    expect(body?.toString()).toBe("grant_type=client_credentials");
    expect(body?.toString()).not.toContain("csecret");
    expect(body?.toString()).not.toContain("client_secret");

    const searchCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/v1/search"));
    expect(searchCall).toBeDefined();
    expect(String(searchCall![0])).toContain("limit=10");
    const [, searchInit] = searchCall!;
    const sh = searchInit?.headers as Record<string, string>;
    expect(sh.Authorization).toBe("Bearer tok");
  });

  it("searchSpotifyTracks returns tracks without calling audio-features", async () => {
    vi.resetModules();
    const track = {
      id: "6rqhFgwbK9XVGM28sp6Gxn",
      name: "Lift",
      duration_ms: 180000,
      external_urls: {
        spotify: "https://open.spotify.com/track/6rqhFgwbK9XVGM28sp6Gxn",
      },
    };

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const u = url.toString();
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tok3", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/search")) {
        return new Response(JSON.stringify({ tracks: { items: [track] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const cfgMod = await import("@/lib/spotify/spotify-config");
    vi.spyOn(cfgMod, "getSpotifyServerConfigOrNull").mockReturnValue({
      clientId: "cid",
      clientSecret: "csecret",
      redirectUri: null,
      apiBaseUrl: "https://api.spotify.com",
      tokenUrl: "https://accounts.spotify.com/api/token",
      market: null,
    });

    const clientMod = await import("@/lib/spotify/spotify-client");
    const out = await clientMod.searchSpotifyTracks("squat");

    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.tracks.length).toBe(1);
    expect(out.tracks[0]?.bpm).toBeNull();
    expect(out.tracks[0]?.tempo).toBeNull();

    const afCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/v1/audio-features"));
    expect(afCall).toBeUndefined();
  });

  it("reuses cached token for a second search (single token POST)", async () => {
    vi.resetModules();
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const u = url.toString();
      if (u.includes("/api/token")) {
        return new Response(JSON.stringify({ access_token: "tok2", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/v1/search")) {
        return new Response(JSON.stringify({ tracks: { items: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const cfgMod = await import("@/lib/spotify/spotify-config");
    vi.spyOn(cfgMod, "getSpotifyServerConfigOrNull").mockReturnValue({
      clientId: "cid",
      clientSecret: "csecret",
      redirectUri: null,
      apiBaseUrl: "https://api.spotify.com",
      tokenUrl: "https://accounts.spotify.com/api/token",
      market: null,
    });

    const clientMod = await import("@/lib/spotify/spotify-client");
    await clientMod.searchSpotifyTracks("a");
    await clientMod.searchSpotifyTracks("b");

    const tokenPosts = fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/token"));
    expect(tokenPosts.length).toBe(1);
    expect(fetchMock.mock.calls.length).toBe(3);
  });
});
