import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getSpotifyReadiness,
  getSpotifyServerConfigOrNull,
} from "@/lib/spotify/spotify-config";

describe("spotify-config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports not configured when env vars are missing", () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "");
    const r = getSpotifyReadiness();
    expect(r.configured).toBe(false);
    expect(r.missing).toContain("SPOTIFY_CLIENT_ID");
    expect(r.missing).toContain("SPOTIFY_CLIENT_SECRET");
    expect(getSpotifyServerConfigOrNull()).toBeNull();
  });

  it("returns config when id and secret are set (values not exposed via readiness)", () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "id-test");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "secret-test");
    vi.stubEnv("SPOTIFY_REDIRECT_URI", "https://example.com/cb");
    const r = getSpotifyReadiness();
    expect(r.configured).toBe(true);
    expect(r.missing).toEqual([]);
    const cfg = getSpotifyServerConfigOrNull();
    expect(cfg).not.toBeNull();
    expect(cfg?.clientId).toBe("id-test");
    expect(cfg?.clientSecret).toBe("secret-test");
    expect(cfg?.redirectUri).toBe("https://example.com/cb");
    expect(cfg?.apiBaseUrl).toBe("https://api.spotify.com");
    expect(cfg?.tokenUrl).toBe("https://accounts.spotify.com/api/token");
    expect(cfg?.market).toBeNull();
  });

  it("accepts two-letter SPOTIFY_MARKET", () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "x");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "y");
    vi.stubEnv("SPOTIFY_MARKET", "us");
    const cfg = getSpotifyServerConfigOrNull();
    expect(cfg?.market).toBe("US");
  });

  it("maps UK to GB for SPOTIFY_MARKET", () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "x");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "y");
    vi.stubEnv("SPOTIFY_MARKET", "uk");
    const cfg = getSpotifyServerConfigOrNull();
    expect(cfg?.market).toBe("GB");
  });

  it("treats from_token as invalid for client-credentials search (omit market)", () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "x");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "y");
    vi.stubEnv("SPOTIFY_MARKET", "from_token");
    const cfg = getSpotifyServerConfigOrNull();
    expect(cfg?.market).toBeNull();
  });

  it("ignores non-ISO two-letter SPOTIFY_MARKET", () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "x");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "y");
    vi.stubEnv("SPOTIFY_MARKET", "en");
    const cfg = getSpotifyServerConfigOrNull();
    expect(cfg?.market).toBeNull();
  });

  it("ignores invalid SPOTIFY_MARKET", () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "x");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "y");
    vi.stubEnv("SPOTIFY_MARKET", "USA");
    const cfg = getSpotifyServerConfigOrNull();
    expect(cfg?.market).toBeNull();
  });
});
