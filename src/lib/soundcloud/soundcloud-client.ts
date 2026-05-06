import { normalizeMusicTrackInput } from "@/lib/music/music-track-validation";
import type {
  SoundCloudImportInput,
  SoundCloudSearchOutcome,
  SoundCloudTrackSearchResult,
} from "./soundcloud-types";
import type { NormalizedMusicTrack } from "@/lib/music/music-track-types";
import { getSoundCloudServerConfigOrNull, type SoundCloudServerConfig } from "./soundcloud-config";

/** In-memory token reuse (client credentials); do not log token values. */
let cachedToken: { value: string; expiresAtMs: number } | null = null;

const TOKEN_SKEW_MS = 60_000;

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

async function fetchClientCredentialsToken(cfg: SoundCloudServerConfig): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAtMs > now + TOKEN_SKEW_MS) {
    return cachedToken.value;
  }

  const res = await fetch(`${cfg.authBaseUrl}/oauth/token`, {
    method: "POST",
    headers: {
      accept: "application/json; charset=utf-8",
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: toBasicAuthHeader(cfg.clientId, cfg.clientSecret),
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });

  if (!res.ok) {
    throw new Error("SoundCloud token request failed.");
  }

  const json: unknown = await res.json();
  if (!isRecord(json) || typeof json.access_token !== "string") {
    throw new Error("Invalid SoundCloud token response.");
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

function extractTrackList(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  if (isRecord(json)) {
    if (Array.isArray(json.collection)) return json.collection;
    if (Array.isArray(json.tracks)) return json.tracks;
    if (json.kind === "track") return [json];
  }
  return [];
}

/**
 * Maps a SoundCloud API track resource to safe metadata (no stream / transcode URLs).
 */
export function normalizeSoundCloudTrack(raw: unknown): SoundCloudTrackSearchResult | null {
  if (!isRecord(raw)) return null;
  const idRaw = raw.id;
  const providerTrackId = idRaw != null ? String(idRaw).trim() : "";
  if (!providerTrackId) return null;

  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) return null;

  const permalinkUrl =
    typeof raw.permalink_url === "string" ? raw.permalink_url.trim() : "";
  if (!permalinkUrl || !permalinkUrl.includes("soundcloud.com")) return null;

  let artist: string | null = null;
  if (isRecord(raw.user) && typeof raw.user.username === "string") {
    artist = raw.user.username.trim() || null;
  }

  let artworkUrl: string | null = null;
  if (typeof raw.artwork_url === "string" && raw.artwork_url.trim()) {
    artworkUrl = raw.artwork_url.replace(/-large\./, "-t500x500.");
  }

  let durationMs: number | null = null;
  if (typeof raw.duration === "number" && Number.isFinite(raw.duration)) {
    durationMs = Math.round(raw.duration);
  }

  return {
    providerTrackId,
    title,
    artist,
    permalinkUrl,
    artworkUrl,
    durationMs,
  };
}

/**
 * Official widget embed URL for a SoundCloud permalink (metadata / embed-first MVP).
 */
export function buildSoundCloudEmbedUrl(trackPermalinkUrl: string): string {
  const t = trackPermalinkUrl.trim();
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    throw new Error("Invalid SoundCloud URL.");
  }
  const host = u.hostname.toLowerCase();
  if (host !== "soundcloud.com" && !host.endsWith(".soundcloud.com")) {
    throw new Error("URL must be a soundcloud.com link.");
  }
  return `https://w.soundcloud.com/player/?url=${encodeURIComponent(t)}`;
}

/**
 * Builds a normalized `music_tracks` row for a SoundCloud import (no preview/stream URLs).
 */
export function importSoundCloudTrack(input: SoundCloudImportInput): NormalizedMusicTrack {
  const permalink = input.permalinkUrl.trim();
  const embedUrl =
    input.playbackMode === "embed" ? buildSoundCloudEmbedUrl(permalink) : null;

  return normalizeMusicTrackInput({
    provider: "soundcloud",
    providerTrackId: input.providerTrackId,
    title: input.title,
    artist: input.artist,
    bpm: input.bpm,
    durationMs: input.durationMs,
    artworkUrl: input.artworkUrl,
    embedUrl,
    externalUrl: permalink,
    playbackType: input.playbackMode,
    rightsStatus: "restricted",
    visibility: "private",
    rawMetadata: {
      soundcloud: { provider_track_id: input.providerTrackId },
    },
  });
}

async function authorizedJson(
  cfg: SoundCloudServerConfig,
  pathAndQuery: string
): Promise<unknown> {
  const token = await fetchClientCredentialsToken(cfg);
  const url = `${cfg.apiBaseUrl.replace(/\/$/, "")}${pathAndQuery}`;
  const res = await fetch(url, {
    headers: {
      accept: "application/json; charset=utf-8",
      Authorization: `OAuth ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error(`SoundCloud API request failed (${res.status}).`);
  }
  return res.json();
}

/**
 * Search public tracks (server-side only). Does not return stream URLs.
 */
export async function searchSoundCloudTracks(query: string): Promise<SoundCloudSearchOutcome> {
  const cfg = getSoundCloudServerConfigOrNull();
  if (!cfg) {
    return {
      ok: false,
      code: "not_configured",
      message: "SoundCloud import is not connected yet.",
    };
  }

  const q = query.trim();
  if (!q) {
    return { ok: true, tracks: [] };
  }

  try {
    const json = await authorizedJson(
      cfg,
      `/tracks?q=${encodeURIComponent(q)}&limit=15&linked_partitioning=false`
    );
    const list = extractTrackList(json);
    const tracks: SoundCloudTrackSearchResult[] = [];
    for (const item of list) {
      const n = normalizeSoundCloudTrack(item);
      if (n) tracks.push(n);
    }
    return { ok: true, tracks };
  } catch {
    return {
      ok: false,
      code: "api_error",
      message: "SoundCloud search is temporarily unavailable.",
    };
  }
}

/**
 * Resolve a public SoundCloud permalink to track metadata (server-side only).
 */
export async function resolveSoundCloudPermalink(trackUrl: string): Promise<SoundCloudSearchOutcome> {
  const cfg = getSoundCloudServerConfigOrNull();
  if (!cfg) {
    return {
      ok: false,
      code: "not_configured",
      message: "SoundCloud import is not connected yet.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trackUrl.trim());
  } catch {
    return {
      ok: false,
      code: "api_error",
      message: "Enter a valid SoundCloud track URL.",
    };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "soundcloud.com" && !host.endsWith(".soundcloud.com")) {
    return {
      ok: false,
      code: "api_error",
      message: "Enter a valid SoundCloud track URL.",
    };
  }

  try {
    const json = await authorizedJson(
      cfg,
      `/resolve?url=${encodeURIComponent(parsed.toString())}`
    );
    const n = normalizeSoundCloudTrack(json);
    if (!n) {
      return {
        ok: false,
        code: "api_error",
        message: "Could not read that SoundCloud link.",
      };
    }
    return { ok: true, tracks: [n] };
  } catch {
    return {
      ok: false,
      code: "api_error",
      message: "Could not resolve that SoundCloud link.",
    };
  }
}
