/** Discriminated union of allowed music providers (DB check + app validation). */
export type MusicProvider =
  | "manual"
  | "soundcloud"
  | "spotify"
  | "uploaded_mp3"
  | "royalty_free"
  | "ai_generated"
  | "app_preset";

export type PlaybackType =
  | "none"
  | "external"
  | "embed"
  | "sdk"
  | "stream"
  | "upload";

export type MusicVisibility = "private" | "team" | "app";

export type RightsStatus =
  | "unknown"
  | "user_provided"
  | "licensed"
  | "royalty_free"
  | "app_owned"
  | "restricted";

export const MUSIC_PROVIDERS: readonly MusicProvider[] = [
  "manual",
  "soundcloud",
  "spotify",
  "uploaded_mp3",
  "royalty_free",
  "ai_generated",
  "app_preset",
] as const;

export const PLAYBACK_TYPES: readonly PlaybackType[] = [
  "none",
  "external",
  "embed",
  "sdk",
  "stream",
  "upload",
] as const;

export const MUSIC_VISIBILITIES: readonly MusicVisibility[] = [
  "private",
  "team",
  "app",
] as const;

export const RIGHTS_STATUSES: readonly RightsStatus[] = [
  "unknown",
  "user_provided",
  "licensed",
  "royalty_free",
  "app_owned",
  "restricted",
] as const;

/** Raw user/API input before validation (manual MVP). */
export type MusicTrackInput = {
  provider: MusicProvider;
  /** External catalog id (e.g. Spotify track id, SoundCloud track id / URN fragment). */
  providerTrackId?: string | null;
  title: string;
  artist?: string | null;
  bpm?: number | null;
  durationMs?: number | null;
  artworkUrl?: string | null;
  previewUrl?: string | null;
  embedUrl?: string | null;
  externalUrl?: string | null;
  storagePath?: string | null;
  playbackType?: PlaybackType;
  /** When omitted: manual → user_provided, else unknown (may fail validation). */
  rightsStatus?: RightsStatus;
  licenseLabel?: string | null;
  licenseUrl?: string | null;
  movementTags?: string[];
  moodTags?: string[];
  visibility?: MusicVisibility;
  rawMetadata?: Record<string, unknown>;
};

/** Safe, normalized shape for persistence layer / DTOs. */
export type NormalizedMusicTrack = {
  provider: MusicProvider;
  providerTrackId: string | null;
  title: string;
  artist: string | null;
  bpm: number | null;
  durationMs: number | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  embedUrl: string | null;
  externalUrl: string | null;
  storagePath: string | null;
  playbackType: PlaybackType;
  rightsStatus: RightsStatus;
  licenseLabel: string | null;
  licenseUrl: string | null;
  movementTags: string[];
  moodTags: string[];
  visibility: MusicVisibility;
  rawMetadata: Record<string, unknown>;
};
