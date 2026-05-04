import type { NormalizedMusicTrack } from "@/lib/music/music-track-types";

/** Safe playback modes for Music Bank (no direct stream URL storage). */
export type SoundCloudPlaybackMode = "external" | "embed";

/** One row in SoundCloud search results (metadata only; no stream URLs). */
export type SoundCloudTrackSearchResult = {
  providerTrackId: string;
  title: string;
  artist: string | null;
  permalinkUrl: string;
  artworkUrl: string | null;
  durationMs: number | null;
};

/** Import payload after user picks a track / confirms BPM. */
export type SoundCloudImportInput = {
  providerTrackId: string;
  title: string;
  artist: string | null;
  permalinkUrl: string;
  artworkUrl: string | null;
  durationMs: number | null;
  /** Training BPM; optional at import time, required for Metronome / Just Lift sync. */
  bpm: number | null;
  playbackMode: SoundCloudPlaybackMode;
};

/** Result of mapping import input to a row-ready normalized track. */
export type SoundCloudImportResult = {
  normalized: NormalizedMusicTrack;
};

export type SoundCloudSearchOutcome =
  | { ok: true; tracks: SoundCloudTrackSearchResult[] }
  | { ok: false; code: "not_configured"; message: string }
  | { ok: false; code: "api_error"; message: string };
