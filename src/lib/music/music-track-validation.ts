import type {
  MusicProvider,
  MusicTrackInput,
  NormalizedMusicTrack,
  PlaybackType,
  RightsStatus,
} from "./music-track-types";
import { MUSIC_PROVIDERS, PLAYBACK_TYPES, RIGHTS_STATUSES } from "./music-track-types";

export const BPM_MIN = 20;
export const BPM_MAX = 240;

const TOKEN_PATTERN =
  /\b(bearer\s+[a-z0-9\-._~+/]+=*|api[_-]?key\s*[:=]\s*[^\s]+|secret\s*[:=]\s*[^\s]+|sk_live_[a-z0-9]+|sk_test_[a-z0-9]+|authorization\s*[:=]\s*[^\s]+)\b/i;

/** Private / non-shareable media URL heuristics (block in raw_metadata). */
const PRIVATE_MEDIA_PATTERN =
  /\b(s3\.amazonaws\.com|storage\.googleapis\.com|dropbox\.com|privatelink|internal\.|localhost|\b10\.\d+\.\d+\.\d+)\b/i;

function isValidHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeOptionalUrl(value: string | null | undefined): string | null {
  if (value == null || String(value).trim() === "") return null;
  const t = String(value).trim();
  if (!isValidHttpUrl(t)) {
    throw new Error("Invalid URL.");
  }
  return t;
}

function normalizeTagList(tags: string[] | undefined): string[] {
  if (!tags?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().toLowerCase().replace(/\s+/g, "-");
    if (t.length === 0 || t.length > 64) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

export function assertRawMetadataSafe(meta: Record<string, unknown>): void {
  const stack: unknown[] = [meta];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (cur == null || typeof cur !== "object") continue;
    if (Array.isArray(cur)) {
      for (const item of cur) stack.push(item);
      continue;
    }
    for (const [, v] of Object.entries(cur)) {
      if (typeof v === "string") {
        if (TOKEN_PATTERN.test(v)) {
          throw new Error("raw_metadata must not contain secret tokens.");
        }
        if (PRIVATE_MEDIA_PATTERN.test(v)) {
          throw new Error("raw_metadata must not contain private media URLs.");
        }
        if (/\.(mp4|mov|m4v|webm)(\?|$)/i.test(v)) {
          throw new Error("raw_metadata must not contain video/media file URLs.");
        }
      } else if (typeof v === "object" && v !== null) {
        stack.push(v);
      }
    }
  }
}

function isProvider(value: unknown): value is MusicProvider {
  return typeof value === "string" && (MUSIC_PROVIDERS as readonly string[]).includes(value);
}

function isPlaybackType(value: unknown): value is PlaybackType {
  return typeof value === "string" && (PLAYBACK_TYPES as readonly string[]).includes(value);
}

function isRightsStatus(value: unknown): value is RightsStatus {
  return typeof value === "string" && (RIGHTS_STATUSES as readonly string[]).includes(value);
}

function clampBpm(value: number): number {
  return Math.round(Math.min(Math.max(value, BPM_MIN), BPM_MAX) * 10) / 10;
}

/**
 * Validates and normalizes music track input. Deterministic; no I/O.
 * @throws Error with message suitable for user-facing errors
 */
export function normalizeMusicTrackInput(input: MusicTrackInput): NormalizedMusicTrack {
  const title = String(input.title ?? "").trim();
  if (title.length === 0) {
    throw new Error("Title is required.");
  }
  if (title.length > 500) {
    throw new Error("Title is too long.");
  }

  const provider = input.provider;
  if (!isProvider(provider)) {
    throw new Error("Invalid provider.");
  }

  let playbackType: PlaybackType = isPlaybackType(input.playbackType)
    ? input.playbackType
    : "none";
  if (provider === "uploaded_mp3") {
    playbackType = "upload";
  } else if (provider === "soundcloud" || provider === "spotify") {
    if (playbackType !== "embed" && playbackType !== "external") {
      playbackType = "embed";
    }
  }

  let rightsStatus: RightsStatus;
  if (provider === "uploaded_mp3") {
    rightsStatus = "user_provided";
  } else if (provider === "soundcloud" || provider === "spotify") {
    rightsStatus =
      isRightsStatus(input.rightsStatus) && input.rightsStatus !== "unknown"
        ? input.rightsStatus
        : "restricted";
  } else if (isRightsStatus(input.rightsStatus)) {
    rightsStatus = input.rightsStatus;
  } else if (provider === "manual") {
    rightsStatus = "user_provided";
  } else {
    rightsStatus = "unknown";
  }

  const needsRightsDetail =
    provider !== "manual" &&
    provider !== "app_preset" &&
    provider !== "uploaded_mp3" &&
    provider !== "soundcloud" &&
    provider !== "spotify";
  if (needsRightsDetail && rightsStatus === "unknown") {
    throw new Error("Rights status is required for this provider.");
  }

  const visibility = input.visibility ?? "private";
  if (visibility !== "private" && visibility !== "team" && visibility !== "app") {
    throw new Error("Invalid visibility.");
  }

  if (input.storagePath != null && String(input.storagePath).trim() !== "") {
    if (provider !== "uploaded_mp3") {
      throw new Error("storage_path is only allowed for uploaded_mp3 provider.");
    }
    const sp = String(input.storagePath).trim();
    if (sp.includes("..") || sp.startsWith("/")) {
      throw new Error("Invalid storage path.");
    }
  }

  let bpm: number | null = null;
  if (input.bpm != null && typeof input.bpm === "number") {
    if (!Number.isFinite(input.bpm)) {
      throw new Error("Invalid BPM.");
    }
    bpm = clampBpm(input.bpm);
  }

  let durationMs: number | null = null;
  if (input.durationMs != null) {
    const d = Number(input.durationMs);
    if (!Number.isFinite(d) || d < 0) {
      throw new Error("Invalid duration.");
    }
    durationMs = Math.round(d);
  }

  const artworkUrl = normalizeOptionalUrl(input.artworkUrl ?? null);
  let previewUrl = normalizeOptionalUrl(input.previewUrl ?? null);
  if (provider === "soundcloud" || provider === "spotify") {
    previewUrl = null;
  }
  const embedUrl = normalizeOptionalUrl(input.embedUrl ?? null);
  const externalUrl = normalizeOptionalUrl(input.externalUrl ?? null);
  const licenseUrl = normalizeOptionalUrl(input.licenseUrl ?? null);

  const storagePath =
    input.storagePath != null && String(input.storagePath).trim() !== ""
      ? String(input.storagePath).trim()
      : null;

  const artist =
    input.artist != null && String(input.artist).trim() !== ""
      ? String(input.artist).trim().slice(0, 500)
      : null;

  const licenseLabel =
    input.licenseLabel != null && String(input.licenseLabel).trim() !== ""
      ? String(input.licenseLabel).trim().slice(0, 500)
      : null;

  const movementTags = normalizeTagList(input.movementTags);
  const moodTags = normalizeTagList(input.moodTags);

  let providerTrackId: string | null = null;
  if (input.providerTrackId != null && String(input.providerTrackId).trim() !== "") {
    const p = String(input.providerTrackId).trim().slice(0, 256);
    if (!/^[\w:.-]+$/.test(p)) {
      throw new Error("Invalid provider track id.");
    }
    providerTrackId = p;
  }

  const rawMetadata =
    input.rawMetadata && typeof input.rawMetadata === "object" && !Array.isArray(input.rawMetadata)
      ? { ...input.rawMetadata }
      : {};

  assertRawMetadataSafe(rawMetadata);

  return {
    provider,
    providerTrackId,
    title,
    artist,
    bpm,
    durationMs,
    artworkUrl,
    previewUrl,
    embedUrl,
    externalUrl,
    storagePath,
    playbackType,
    rightsStatus,
    licenseLabel,
    licenseUrl,
    movementTags,
    moodTags,
    visibility,
    rawMetadata,
  };
}

/** Input for Phase-1 manual private tracks from the athlete app. */
export type ManualMusicTrackFormInput = {
  title: string;
  artist?: string | null;
  bpm?: number | null;
  movementTags?: string[];
  moodTags?: string[];
};

export function normalizeManualMusicTrackForm(
  input: ManualMusicTrackFormInput
): NormalizedMusicTrack {
  return normalizeMusicTrackInput({
    provider: "manual",
    title: input.title,
    artist: input.artist,
    bpm: input.bpm ?? null,
    movementTags: input.movementTags,
    moodTags: input.moodTags,
    rightsStatus: "user_provided",
    visibility: "private",
    playbackType: "none",
    rawMetadata: {},
  });
}

/** Metadata-only row before or after MP3 object upload (Phase 6D). */
export type UploadedMp3MusicTrackFormInput = {
  title: string;
  artist?: string | null;
  bpm?: number | null;
  movementTags?: string[];
  moodTags?: string[];
  /** When null, row is reserved before upload completes. */
  storagePath?: string | null;
};

export function normalizeUploadedMp3MusicTrackForm(
  input: UploadedMp3MusicTrackFormInput
): NormalizedMusicTrack {
  return normalizeMusicTrackInput({
    provider: "uploaded_mp3",
    title: input.title,
    artist: input.artist,
    bpm: input.bpm ?? null,
    storagePath: input.storagePath ?? null,
    playbackType: "upload",
    rightsStatus: "user_provided",
    visibility: "private",
    movementTags: input.movementTags,
    moodTags: input.moodTags,
    rawMetadata: { athlete_upload: true },
  });
}
