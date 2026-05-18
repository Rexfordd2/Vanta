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

/** Spotify `GET /v1/search` documents `limit` range 0–10 per item type (values above 10 yield HTTP 400). */
const SPOTIFY_SEARCH_LIMIT = 10;

/** Spotify track ids are opaque base62-ish strings from the Web API. */
const SPOTIFY_TRACK_ID_RE = /^[A-Za-z0-9]+$/;

function isRecord(x: unknown): x is Record<string, unknown> {
  return x != null && typeof x === "object" && !Array.isArray(x);
}

/** Structured ops log — never include tokens, secrets, or Authorization headers. */
function logSpotifyDiag(payload: Record<string, string | number | boolean | null | undefined>) {
  console.error(JSON.stringify({ scope: "vanta.spotify", ...payload }));
}

/**
 * Safe Spotify error fields from a failed JSON body (OAuth or Web API shape).
 * Does not log raw payloads. Consumes the response body once.
 */
async function spotifyErrorFieldsFromFailedResponse(
  res: Response
): Promise<{ spotifyErrorType?: string; spotifyErrorHint?: string }> {
  try {
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return {};
    }
    if (!isRecord(json)) return {};
    let spotifyErrorType: string | undefined;
    let spotifyErrorHint: string | undefined;
    if (typeof json.error === "string") {
      spotifyErrorType = json.error;
    } else if (isRecord(json.error)) {
      const st = json.error.status;
      if (typeof st === "number" && Number.isFinite(st)) spotifyErrorType = `web_api_${st}`;
      else spotifyErrorType = "web_api_error_object";
      const msg = json.error.message;
      if (typeof msg === "string" && msg.length) spotifyErrorHint = msg.slice(0, 120);
    }
    return { spotifyErrorType, spotifyErrorHint };
  } catch {
    return {};
  }
}

function toBasicAuthHeader(clientId: string, clientSecret: string): string {
  const pair = `${clientId}:${clientSecret}`;
  if (typeof Buffer !== "undefined") {
    return `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
  }
  return `Basic ${btoa(pair)}`;
}

function commitSpotifyTokenCache(accessToken: string, expiresInSec: number) {
  const now = Date.now();
  cachedToken = {
    value: accessToken,
    expiresAtMs: now + expiresInSec * 1000,
  };
}

type TokenPostResult =
  | { ok: true; accessToken: string; expiresInSec: number }
  | { ok: false; httpStatus: number; spotifyErrorType?: string };

async function fetchSpotifyClientCredentialsOnce(
  cfg: SpotifyServerConfig
): Promise<TokenPostResult> {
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
    const { spotifyErrorType, spotifyErrorHint } = await spotifyErrorFieldsFromFailedResponse(res);
    logSpotifyDiag({
      stage: "token_http_error",
      httpStatus: res.status,
      spotifyErrorType: spotifyErrorType ?? null,
      spotifyErrorHint: spotifyErrorHint ?? null,
    });
    return { ok: false, httpStatus: res.status, spotifyErrorType };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    logSpotifyDiag({ stage: "token_json_parse_error", httpStatus: res.status });
    return { ok: false, httpStatus: res.status };
  }

  if (!isRecord(json) || typeof json.access_token !== "string") {
    logSpotifyDiag({ stage: "token_invalid_shape", httpStatus: res.status });
    return { ok: false, httpStatus: res.status };
  }

  const expiresIn =
    typeof json.expires_in === "number" && Number.isFinite(json.expires_in)
      ? json.expires_in
      : 3600;

  return { ok: true, accessToken: json.access_token, expiresInSec: expiresIn };
}

/** One automatic retry on Spotify 5xx token responses (safe: read-only token mint). */
async function postSpotifyClientCredentials(cfg: SpotifyServerConfig): Promise<TokenPostResult> {
  const first = await fetchSpotifyClientCredentialsOnce(cfg);
  if (!first.ok && first.httpStatus >= 500) {
    return fetchSpotifyClientCredentialsOnce(cfg);
  }
  return first;
}

export async function getSpotifyClientCredentialsToken(cfg: SpotifyServerConfig): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAtMs > now + TOKEN_SKEW_MS) {
    return cachedToken.value;
  }

  const result = await postSpotifyClientCredentials(cfg);
  if (!result.ok) {
    throw new Error("Spotify token request failed.");
  }

  commitSpotifyTokenCache(result.accessToken, result.expiresInSec);
  return cachedToken!.value;
}

/** Staging / ops: token + search probe. Gated by INTERNAL_READINESS_SECRET at the route. */
export type SpotifyWebApiProbeResult = {
  configured: boolean;
  tokenStatus: "skipped" | "success" | "fail";
  tokenHttpStatus: number | null;
  spotifyTokenErrorType?: string;
  searchStatus: "skipped" | "success" | "fail";
  searchHttpStatus: number | null;
  spotifySearchErrorType?: string;
  normalizedResultCount: number | null;
};

export async function probeSpotifyWebApi(): Promise<SpotifyWebApiProbeResult> {
  const cfg = getSpotifyServerConfigOrNull();
  if (!cfg) {
    return {
      configured: false,
      tokenStatus: "skipped",
      tokenHttpStatus: null,
      searchStatus: "skipped",
      searchHttpStatus: null,
      normalizedResultCount: null,
    };
  }

  const tokenOutcome = await postSpotifyClientCredentials(cfg);
  if (!tokenOutcome.ok) {
    return {
      configured: true,
      tokenStatus: "fail",
      tokenHttpStatus: tokenOutcome.httpStatus,
      spotifyTokenErrorType: tokenOutcome.spotifyErrorType,
      searchStatus: "skipped",
      searchHttpStatus: null,
      normalizedResultCount: null,
    };
  }

  commitSpotifyTokenCache(tokenOutcome.accessToken, tokenOutcome.expiresInSec);

  const params = new URLSearchParams({
    type: "track",
    q: "workout",
    limit: String(SPOTIFY_SEARCH_LIMIT),
  });
  if (cfg.market) {
    params.set("market", cfg.market);
  }

  const base = cfg.apiBaseUrl.replace(/\/$/, "");
  const searchUrl = `${base}/v1/search?${params.toString()}`;
  const sres = await fetch(searchUrl, {
    headers: {
      accept: "application/json",
      Authorization: `Bearer ${tokenOutcome.accessToken}`,
    },
  });

  if (!sres.ok) {
    const { spotifyErrorType: spotifySearchErrorType, spotifyErrorHint } =
      await spotifyErrorFieldsFromFailedResponse(sres);
    logSpotifyDiag({
      stage: "probe_search_http_error",
      httpStatus: sres.status,
      spotifyErrorType: spotifySearchErrorType ?? null,
      spotifyErrorHint: spotifyErrorHint ?? null,
      spotifyMarket: cfg.market ?? null,
    });
    return {
      configured: true,
      tokenStatus: "success",
      tokenHttpStatus: 200,
      searchStatus: "fail",
      searchHttpStatus: sres.status,
      spotifySearchErrorType,
      normalizedResultCount: null,
    };
  }

  let sjson: unknown;
  try {
    sjson = await sres.json();
  } catch {
    logSpotifyDiag({ stage: "probe_search_json_parse_error", httpStatus: sres.status });
    return {
      configured: true,
      tokenStatus: "success",
      tokenHttpStatus: 200,
      searchStatus: "fail",
      searchHttpStatus: sres.status,
      normalizedResultCount: null,
    };
  }

  const items: unknown[] =
    isRecord(sjson) && isRecord(sjson.tracks) && Array.isArray(sjson.tracks.items)
      ? sjson.tracks.items
      : [];

  let normalizedResultCount = 0;
  for (const item of items) {
    if (normalizeSpotifyTrack(item)) normalizedResultCount += 1;
  }

  return {
    configured: true,
    tokenStatus: "success",
    tokenHttpStatus: 200,
    searchStatus: "success",
    searchHttpStatus: sres.status,
    normalizedResultCount,
  };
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
 * Accepts open.spotify.com track URLs including optional locale segments
 * (e.g. /intl-de/track/:id). Returns canonical https://open.spotify.com/track/:id.
 */
export function parseOpenSpotifyTrackWebUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return null;
    if (!u.hostname.toLowerCase().endsWith("open.spotify.com")) return null;
    const segments = u.pathname.split("/").filter(Boolean);
    const trackIdx = segments.lastIndexOf("track");
    if (trackIdx < 0 || trackIdx >= segments.length - 1) return null;
    const id = (segments[trackIdx + 1] ?? "").split("?")[0] ?? "";
    if (!id || !SPOTIFY_TRACK_ID_RE.test(id)) return null;
    return `https://open.spotify.com/track/${id}`;
  } catch {
    return null;
  }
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
    externalUrl = parseOpenSpotifyTrackWebUrl(raw.external_urls.spotify.trim());
  }
  if (!externalUrl) {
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

  let previewUrl: string | null = null;
  if (typeof raw.preview_url === "string") {
    const p = raw.preview_url.trim();
    if (p.startsWith("https://")) previewUrl = p;
  }

  return {
    trackId: providerTrackId,
    providerTrackId,
    title,
    artist,
    externalUrl,
    spotifyUri: `spotify:track:${providerTrackId}`,
    artworkUrl,
    durationMs,
    previewUrl,
    explicit,
    popularity,
    albumName,
    tempo: null,
    bpm: null,
    bpmSource: null,
    bpmUnavailableReason: null,
    bpmAlternates: [],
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
  if (input.bpmSource != null) spotifyMeta.bpm_source = input.bpmSource;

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
    const { spotifyErrorType, spotifyErrorHint } = await spotifyErrorFieldsFromFailedResponse(res);
    logSpotifyDiag({
      stage: "search_http_error",
      httpStatus: res.status,
      spotifyErrorType: spotifyErrorType ?? null,
      spotifyErrorHint: spotifyErrorHint ?? null,
      spotifyMarket: cfg.market ?? null,
    });
    throw new Error(`Spotify API request failed (${res.status}).`);
  }
  try {
    return await res.json();
  } catch {
    logSpotifyDiag({ stage: "search_json_parse_error", httpStatus: res.status });
    throw new Error("Spotify API response was not valid JSON.");
  }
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
      limit: String(SPOTIFY_SEARCH_LIMIT),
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
  } catch (err) {
    const errorLabel = err instanceof Error ? err.message.slice(0, 160) : "unknown_error";
    logSpotifyDiag({
      stage: "search_caught",
      errorLabel,
    });
    return {
      ok: false,
      code: "api_error",
      message: "Spotify search is temporarily unavailable.",
    };
  }
}
