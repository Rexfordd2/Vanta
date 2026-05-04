import { normalizeMusicTrackInput } from "@/lib/music/music-track-validation";
import type { NormalizedMusicTrack } from "@/lib/music/music-track-types";
import { getSpotifyServerConfigOrNull, type SpotifyServerConfig } from "./spotify-config";
import type {
  SpotifyImportInput,
  SpotifySearchOutcome,
  SpotifyTrackSearchResult,
} from "./spotify-types";

/** In-memory token reuse (client credentials); do not log token values. */
let cachedToken: { value: string; expiresAtMs: number } | null = null;

const TOKEN_SKEW_MS = 60_000;

/** Spotify track ids are opaque base62-ish strings from the Web API. */
const SPOTIFY_TRACK_ID_RE = /^[A-Za-z0-9]+$/;

function isRecord(x: unknown): x is Record<string, unknown> {
  return x != null && typeof x === "object" && !Array.isArray(x);
}

function toBasicAuthHeader(clientId: string, clientSecret: string): string {
  const pair = `${clientId}:${clientSecret}`;
  if (typeof Buffer !== "undefined") {
    return `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
  }
  return `Basic ${btoa(pair)}`;
}

export async function getSpotifyClientCredentialsToken(cfg: SpotifyServerConfig): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAtMs > now + TOKEN_SKEW_MS) {
    return cachedToken.value;
  }

  const res = await fetch(cfg.tokenUrl.replace(/\/$/, ""), {
    method: "POST",
    headers: {
      accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: toBasicAuthHeader(cfg.clientId, cfg.clientSecret),
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });

  if (!res.ok) {
    throw new Error("Spotify token request failed.");
  }

  const json: unknown = await res.json();
  if (!isRecord(json) || typeof json.access_token !== "string") {
    throw new Error("Invalid Spotify token response.");
  }
  const expiresIn =
    typeof json.expires_in === "number" && Number.isFinite(json.expires_in)
      ? json.expires_in
      : 3600;
  cachedToken = {
    value: json.access_token,
    expiresAtMs: now + expiresIn * 1000,
  };
  return cachedToken.value;
}

function pickArtworkUrl(album: unknown): string | null {
  if (!isRecord(album) || !Array.isArray(album.images)) return null;
  const ranked = album.images
    .filter(isRecord)
    .map((img) => ({
      url: typeof img.url === "string" ? img.url.trim() : "",
      w: typeof img.width === "number" && Number.isFinite(img.width) ? img.width : 0,
    }))
    .filter((x) => x.url.startsWith("https://"))
    .sort((a, b) => b.w - a.w);
  return ranked[0]?.url ?? null;
}

function albumNameFromRaw(album: unknown): string | null {
  if (!isRecord(album)) return null;
  const name = typeof album.name === "string" ? album.name.trim() : "";
  return name || null;
}

/**
 * Maps a Spotify Web API track resource to safe metadata (no preview / streaming URLs).
 */
export function normalizeSpotifyTrack(raw: unknown): SpotifyTrackSearchResult | null {
  if (!isRecord(raw)) return null;

  const providerTrackId =
    typeof raw.id === "string" ? raw.id.trim() : raw.id != null ? String(raw.id).trim() : "";
  if (!providerTrackId || !SPOTIFY_TRACK_ID_RE.test(providerTrackId)) return null;

  const title = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!title) return null;

  let externalUrl: string | null = null;
  if (isRecord(raw.external_urls) && typeof raw.external_urls.spotify === "string") {
    externalUrl = raw.external_urls.spotify.trim();
  }
  if (!externalUrl || !externalUrl.startsWith("https://open.spotify.com/track/")) {
    return null;
  }

  let artist: string | null = null;
  if (Array.isArray(raw.artists)) {
    const names = raw.artists
      .filter(isRecord)
      .map((a) => (typeof a.name === "string" ? a.name.trim() : ""))
      .filter(Boolean);
    artist = names.length ? names.join(", ") : null;
  }

  let durationMs: number | null = null;
  if (typeof raw.duration_ms === "number" && Number.isFinite(raw.duration_ms)) {
    durationMs = Math.round(raw.duration_ms);
  }

  const explicit = typeof raw.explicit === "boolean" ? raw.explicit : undefined;
  const popularity =
    typeof raw.popularity === "number" && Number.isFinite(raw.popularity)
      ? raw.popularity
      : undefined;

  const artworkUrl = pickArtworkUrl(raw.album);
  const albumName = albumNameFromRaw(raw.album);

  return {
    providerTrackId,
    title,
    artist,
    externalUrl,
    artworkUrl,
    durationMs,
    explicit,
    popularity,
    albumName,
  };
}

/**
 * Official Spotify embed URL for a track id (iframe-safe host).
 */
export function buildSpotifyEmbedUrl(trackId: string): string {
  const id = trackId.trim();
  if (!id || !SPOTIFY_TRACK_ID_RE.test(id)) {
    throw new Error("Invalid Spotify track id.");
  }
  return `https://open.spotify.com/embed/track/${id}`;
}

function buildSpotifyRawMetadata(input: SpotifyImportInput): Record<string, unknown> {
  const spotifyMeta: Record<string, unknown> = {
    provider_track_id: input.providerTrackId,
  };
  if (input.explicit !== undefined) spotifyMeta.explicit = input.explicit;
  if (input.popularity !== undefined) spotifyMeta.popularity = input.popularity;

  const meta: Record<string, unknown> = { spotify: spotifyMeta };
  if (input.albumName) {
    meta.album = { name: input.albumName };
  }
  return meta;
}

/**
 * Builds a normalized `music_tracks` row for a Spotify import (no preview/stream URLs).
 */
export function importSpotifyTrack(input: SpotifyImportInput): NormalizedMusicTrack {
  const embedUrl =
    input.playbackMode === "embed" ? buildSpotifyEmbedUrl(input.providerTrackId) : null;

  return normalizeMusicTrackInput({
    provider: "spotify",
    providerTrackId: input.providerTrackId,
    title: input.title,
    artist: input.artist,
    bpm: input.bpm,
    durationMs: input.durationMs,
    artworkUrl: input.artworkUrl,
    embedUrl,
    externalUrl: input.externalUrl,
    playbackType: input.playbackMode,
    rightsStatus: "restricted",
    visibility: "private",
    rawMetadata: buildSpotifyRawMetadata(input),
  });
}

async function bearerJson(
  cfg: SpotifyServerConfig,
  pathAndQuery: string
): Promise<unknown> {
  const token = await getSpotifyClientCredentialsToken(cfg);
  const base = cfg.apiBaseUrl.replace(/\/$/, "");
  const url = `${base}${pathAndQuery.startsWith("/") ? "" : "/"}${pathAndQuery}`;
  const res = await fetch(url, {
    headers: {
      accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Spotify API request failed (${res.status}).`);
  }
  return res.json();
}

/**
 * Search tracks (server-side only). Does not return preview URLs.
 */
export async function searchSpotifyTracks(query: string): Promise<SpotifySearchOutcome> {
  const cfg = getSpotifyServerConfigOrNull();
  if (!cfg) {
    return {
      ok: false,
      code: "not_configured",
      message: "Spotify import is not connected yet.",
    };
  }

  const q = query.trim();
  if (!q) {
    return { ok: true, tracks: [] };
  }

  try {
    const params = new URLSearchParams({
      type: "track",
      q,
      limit: "15",
    });
    if (cfg.market) {
      params.set("market", cfg.market);
    }

    const json = await bearerJson(cfg, `/v1/search?${params.toString()}`);
    const items: unknown[] =
      isRecord(json) &&
      isRecord(json.tracks) &&
      Array.isArray(json.tracks.items)
        ? json.tracks.items
        : [];

    const tracks: SpotifyTrackSearchResult[] = [];
    for (const item of items) {
      const n = normalizeSpotifyTrack(item);
      if (n) tracks.push(n);
    }
    return { ok: true, tracks };
  } catch {
    return {
      ok: false,
      code: "api_error",
      message: "Spotify search is temporarily unavailable.",
    };
  }
}
