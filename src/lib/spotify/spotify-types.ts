import type { NormalizedMusicTrack } from "@/lib/music/music-track-types";

/** Safe playback modes for Music Bank (no Spotify stream URL storage). */
export type SpotifyPlaybackMode = "external" | "embed";

/** One Spotify search hit — metadata only (no preview / audio URLs). */
export type SpotifyTrackSearchResult = {
  providerTrackId: string;
  title: string;
  artist: string | null;
  externalUrl: string;
  artworkUrl: string | null;
  durationMs: number | null;
  explicit?: boolean;
  popularity?: number;
  albumName?: string | null;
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
};

export type SpotifyImportResult = {
  normalized: NormalizedMusicTrack;
};

export type SpotifySearchOutcome =
  | { ok: true; tracks: SpotifyTrackSearchResult[] }
  | { ok: false; code: "not_configured"; message: string }
  | { ok: false; code: "api_error"; message: string };
