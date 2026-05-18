import type { SupabaseClient } from "@supabase/supabase-js";

import {
  beatIntervalMsFromBpm,
  normalizeTrustedAutomaticBpm,
  suggestAlternateTrainingBpms,
} from "@/lib/music/bpm-training";
import type { Database } from "@/lib/supabase/database.types";
import {
  getCommunitySpotifyBpmFromMusicTracks,
  getSpotifyTrackBpmCacheBatch,
  upsertSpotifyTrackBpmCache,
} from "@/lib/supabase/repositories/spotify-track-bpm-cache";
import { getSpotifyClientCredentialsToken } from "@/lib/spotify/spotify-client";
import type { SpotifyServerConfig } from "@/lib/spotify/spotify-config";
import type {
  SpotifyBpmSource,
  SpotifyTrackSearchResult,
} from "@/lib/spotify/spotify-types";

function isRecord(x: unknown): x is Record<string, unknown> {
  return x != null && typeof x === "object" && !Array.isArray(x);
}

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

function logSpotifyBpmDiag(payload: Record<string, string | number | boolean | null | undefined>) {
  console.error(JSON.stringify({ scope: "vanta.spotify", ...payload }));
}

function applyResolvedBpm(
  track: SpotifyTrackSearchResult,
  bpm: number,
  source: SpotifyBpmSource,
  unavailableReason: null
): void {
  track.bpm = bpm;
  track.tempo = bpm;
  track.bpmSource = source;
  track.bpmUnavailableReason = unavailableReason;
}

function markUnavailable(track: SpotifyTrackSearchResult, reason: string): void {
  track.bpm = null;
  track.tempo = null;
  track.bpmSource = null;
  track.bpmUnavailableReason = reason;
}

async function bearerJsonMaybe(
  cfg: SpotifyServerConfig,
  pathAndQuery: string
): Promise<{ ok: true; json: unknown } | { ok: false; httpStatus: number; label: string }> {
  try {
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
      logSpotifyBpmDiag({
        stage: "audio_features_http",
        httpStatus: res.status,
        spotifyErrorType: spotifyErrorType ?? null,
        spotifyErrorHint: spotifyErrorHint ?? null,
      });
      return {
        ok: false,
        httpStatus: res.status,
        label: `http_${res.status}_${spotifyErrorType ?? "unknown"}`,
      };
    }
    try {
      const json: unknown = await res.json();
      return { ok: true, json };
    } catch {
      return { ok: false, httpStatus: res.status, label: "invalid_json" };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 120) : "fetch_error";
    logSpotifyBpmDiag({ stage: "audio_features_fetch_error", errorLabel: msg });
    return { ok: false, httpStatus: 0, label: "fetch_failed" };
  }
}

export type GetTrackBpmResult = {
  bpm: number | null;
  bpmSource: SpotifyBpmSource | null;
  bpmUnavailableReason: string | null;
  beatIntervalMs: number | null;
};

/**
 * Resolve BPM for one Spotify track id: cache → Spotify audio features → community imports.
 * Does not throw. Suitable for server-side use with optional admin client.
 */
export async function getTrackBpm(
  trackId: string,
  options: {
    cfg: SpotifyServerConfig | null;
    supabaseAdmin: SupabaseClient<Database> | null;
  }
): Promise<GetTrackBpmResult> {
  const synthetic: SpotifyTrackSearchResult = {
    trackId,
    providerTrackId: trackId,
    title: "Track",
    artist: null,
    externalUrl: `https://open.spotify.com/track/${trackId}`,
    artworkUrl: null,
    durationMs: null,
    previewUrl: null,
    spotifyUri: `spotify:track:${trackId}`,
    tempo: null,
    bpm: null,
    bpmSource: null,
    bpmUnavailableReason: null,
    bpmAlternates: [],
  };
  await enrichSpotifySearchResultsWithBpm([synthetic], options);
  const bpm = synthetic.bpm;
  return {
    bpm,
    bpmSource: synthetic.bpmSource,
    bpmUnavailableReason: synthetic.bpmUnavailableReason,
    beatIntervalMs: bpm != null ? beatIntervalMsFromBpm(bpm) : null,
  };
}

export async function enrichSpotifySearchResultsWithBpm(
  tracks: SpotifyTrackSearchResult[],
  options: {
    cfg: SpotifyServerConfig | null;
    supabaseAdmin: SupabaseClient<Database> | null;
  }
): Promise<void> {
  if (tracks.length === 0) return;

  const admin = options.supabaseAdmin;
  const cfg = options.cfg;

  const cached = admin
    ? await getSpotifyTrackBpmCacheBatch(
        admin,
        tracks.map((t) => t.providerTrackId)
      )
    : new Map();

  for (const t of tracks) {
    const row = cached.get(t.providerTrackId);
    if (row) {
      const trusted = normalizeTrustedAutomaticBpm(Number(row.bpm));
      if (trusted != null) {
        applyResolvedBpm(t, trusted, "cached", null);
      }
    }
  }

  const needApi = tracks.filter((t) => t.bpm == null);
  let batchApiLabel: string | null = null;

  if (cfg && needApi.length > 0) {
    const chunkSize = 80;
    for (let i = 0; i < needApi.length; i += chunkSize) {
      const chunk = needApi.slice(i, i + chunkSize);
      const ids = chunk.map((x) => x.providerTrackId).join(",");
      const out = await bearerJsonMaybe(cfg, `/v1/audio-features?ids=${ids}`);
      if (!out.ok) {
        batchApiLabel = out.label;
        break;
      }
      const json = out.json;
      const list =
        isRecord(json) && Array.isArray(json.audio_features)
          ? (json.audio_features as unknown[])
          : [];
      for (const row of list) {
        if (!isRecord(row)) continue;
        const id = typeof row.id === "string" ? row.id : null;
        if (!id) continue;
        const trusted = normalizeTrustedAutomaticBpm(row.tempo);
        const tr = chunk.find((x) => x.providerTrackId === id);
        if (!tr) continue;
        if (trusted != null) {
          applyResolvedBpm(tr, trusted, "spotify_audio_features", null);
          if (admin) {
            await upsertSpotifyTrackBpmCache(admin, {
              trackId: id,
              bpm: trusted,
              source: "spotify_audio_features",
            });
          }
        } else if (
          typeof row.tempo === "number" &&
          Number.isFinite(row.tempo) &&
          row.tempo > 0
        ) {
          markUnavailable(tr, "tempo_outside_trusted_range");
        }
      }
    }
  }

  const needFallback = tracks.filter((t) => t.bpm == null);
  if (admin) {
    for (const t of needFallback) {
      if (t.bpmUnavailableReason) continue;
      const raw = await getCommunitySpotifyBpmFromMusicTracks(admin, t.providerTrackId);
      const trusted = raw != null ? normalizeTrustedAutomaticBpm(raw) : null;
      if (trusted != null) {
        applyResolvedBpm(t, trusted, "fallback", null);
        await upsertSpotifyTrackBpmCache(admin, {
          trackId: t.providerTrackId,
          bpm: trusted,
          source: "fallback",
        });
      } else {
        if (!cfg) {
          markUnavailable(t, "spotify_not_configured");
        } else if (batchApiLabel) {
          markUnavailable(t, `spotify_audio_features:${batchApiLabel}`);
        } else {
          markUnavailable(t, "bpm_unknown");
        }
      }
    }
  } else {
    for (const t of needFallback) {
      if (t.bpmUnavailableReason) continue;
      if (batchApiLabel) {
        markUnavailable(t, `spotify_audio_features:${batchApiLabel}`);
      } else {
        markUnavailable(t, "bpm_unknown");
      }
    }
  }

  for (const t of tracks) {
    t.bpmAlternates = t.bpm != null ? suggestAlternateTrainingBpms(t.bpm) : [];
    if (t.bpm == null && !t.bpmUnavailableReason) {
      markUnavailable(t, "bpm_unknown");
    }
  }
}
