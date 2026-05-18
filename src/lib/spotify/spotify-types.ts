import type { NormalizedMusicTrack } from "@/lib/music/music-track-types";

/** Safe playback modes for Music Bank (no Spotify stream URL storage). */
export type SpotifyPlaybackMode = "external" | "embed";

export type SpotifyBpmSource =
  | "spotify_audio_features"
  | "cached"
  | "fallback"
  | "manual";

/** One Spotify search hit — server-rounded metadata; preview URL from search only (not stored on import). */
export type SpotifyTrackSearchResult = {
  /** Same as `providerTrackId` (Web API track id). */
  trackId: string;
  providerTrackId: string;
  title: string;
  artist: string | null;
  externalUrl: string;
  /** Spotify `spotify:track:{id}` URI. */
  spotifyUri: string;
  artworkUrl: string | null;
  durationMs: number | null;
  /** Short preview URL when Spotify returns one on the track resource. */
  previewUrl: string | null;
  explicit?: boolean;
  popularity?: number;
  albumName?: string | null;
  /** Mirrors `bpm` for backward compatibility. */
  tempo: number | null;
  /** Training BPM when trusted (40–240) from Spotify, cache, or community fallback. */
  bpm: number | null;
  bpmSource: SpotifyBpmSource | null;
  /** Machine-oriented reason when `bpm` is null (for UI copy / support). */
  bpmUnavailableReason: string | null;
  /** Half-time / double-time alternatives in the trusted band (e.g. 70 → [140]). */
  bpmAlternates: number[];
};

export type SpotifyImportInput = {
  providerTrackId: string;
  title: string;
  artist: string | null;
  externalUrl: string;
  artworkUrl: string | null;
  durationMs: number | null;
  bpm: number | null;
  playbackMode: SpotifyPlaybackMode;
  explicit?: boolean;
  popularity?: number;
  albumName?: string | null;
  /** How BPM was chosen (search auto vs manual override). */
  bpmSource?: SpotifyBpmSource | null;
};

export type SpotifyImportResult = {
  normalized: NormalizedMusicTrack;
};

export type SpotifySearchOutcome =
  | { ok: true; tracks: SpotifyTrackSearchResult[] }
  | { ok: false; code: "not_configured"; message: string }
  | { ok: false; code: "api_error"; message: string };
