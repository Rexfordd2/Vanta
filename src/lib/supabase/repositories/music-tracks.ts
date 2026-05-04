import type { NormalizedMusicTrack } from "@/lib/music/music-track-types";
import type { Json } from "@/lib/supabase/database.types";
import type {
  InsertDto,
  MusicTrackRecord,
  SupabaseTypedClient,
} from "../types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "./shared";

function isMissingMusicTracksTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  const message =
    "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
  return code === "42P01" || message.toLowerCase().includes("music_tracks");
}

export function normalizedToMusicTrackInsert(
  userId: string,
  n: NormalizedMusicTrack
): InsertDto<"music_tracks"> {
  return {
    created_by: userId,
    provider: n.provider,
    provider_track_id: n.providerTrackId,
    title: n.title,
    artist: n.artist,
    bpm: n.bpm,
    duration_ms: n.durationMs,
    artwork_url: n.artworkUrl,
    preview_url: n.previewUrl,
    embed_url: n.embedUrl,
    external_url: n.externalUrl,
    storage_path: n.storagePath,
    playback_type: n.playbackType,
    rights_status: n.rightsStatus,
    license_label: n.licenseLabel,
    license_url: n.licenseUrl,
    movement_tags: n.movementTags,
    mood_tags: n.moodTags,
    visibility: n.visibility,
    is_app_preset: false,
    raw_metadata: n.rawMetadata as Json,
  };
}

export async function createMusicTrack(
  client: SupabaseTypedClient,
  userId: string,
  normalized: NormalizedMusicTrack
): Promise<MusicTrackRecord> {
  const { data, error } = await client
    .from("music_tracks")
    .insert(normalizedToMusicTrackInsert(userId, normalized))
    .select("*")
    .single();

  if (error && isMissingMusicTracksTable(error)) {
    throw new Error("Music tracks are not available yet.");
  }

  return assertSupabaseSingleResult(data, error, "Unable to create music track");
}

export async function listMusicTracksForUser(
  client: SupabaseTypedClient
): Promise<MusicTrackRecord[]> {
  const { data, error } = await client
    .from("music_tracks")
    .select("*")
    .order("created_at", { ascending: false });

  if (error && isMissingMusicTracksTable(error)) {
    return [];
  }

  return assertSupabaseResult(data ?? [], error, "Unable to list music tracks");
}

export async function listMyMusicTracks(
  client: SupabaseTypedClient,
  userId: string
): Promise<MusicTrackRecord[]> {
  const { data, error } = await client
    .from("music_tracks")
    .select("*")
    .eq("created_by", userId)
    .eq("is_app_preset", false)
    .order("created_at", { ascending: false });

  if (error && isMissingMusicTracksTable(error)) {
    return [];
  }

  return assertSupabaseResult(data ?? [], error, "Unable to list your music tracks");
}

export async function listAppPresetTracks(
  client: SupabaseTypedClient
): Promise<MusicTrackRecord[]> {
  const { data, error } = await client
    .from("music_tracks")
    .select("*")
    .eq("is_app_preset", true)
    .order("bpm", { ascending: true, nullsFirst: false });

  if (error && isMissingMusicTracksTable(error)) {
    return [];
  }

  return assertSupabaseResult(data ?? [], error, "Unable to list app preset tracks");
}

export async function getMusicTrackById(
  client: SupabaseTypedClient,
  id: string
): Promise<MusicTrackRecord | null> {
  const { data, error } = await client.from("music_tracks").select("*").eq("id", id).maybeSingle();

  if (error && isMissingMusicTracksTable(error)) {
    return null;
  }

  if (error) {
    throw new Error(`Unable to load music track: ${error.message}`);
  }

  return data;
}

export async function updateMusicTrack(
  client: SupabaseTypedClient,
  id: string,
  patch: Partial<InsertDto<"music_tracks">>
): Promise<MusicTrackRecord> {
  const { data, error } = await client
    .from("music_tracks")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error && isMissingMusicTracksTable(error)) {
    throw new Error("Music tracks are not available yet.");
  }

  return assertSupabaseSingleResult(data, error, "Unable to update music track");
}

export async function deleteMusicTrack(client: SupabaseTypedClient, id: string): Promise<void> {
  const { error } = await client.from("music_tracks").delete().eq("id", id);

  if (error && isMissingMusicTracksTable(error)) {
    return;
  }

  if (error) {
    throw new Error(`Unable to delete music track: ${error.message}`);
  }
}
