import { normalizeUploadedMp3MusicTrackForm } from "@/lib/music/music-track-validation";
import {
  assertMusicTrackStoragePathMatchesUpload,
  assertUploadedMp3MimeAndSize,
  sanitizeUploadedMp3Filename,
} from "@/lib/music/uploaded-track-validation";
import {
  buildMusicTrackMp3Path,
  removeMusicTrackMp3Object,
  uploadMusicTrackMp3Object,
} from "@/lib/supabase/storage";
import type { MusicTrackRecord, SupabaseTypedClient } from "../types";
import { createMusicTrack, deleteMusicTrack, updateMusicTrack } from "./music-tracks";

export async function uploadMp3MusicTrackForAthlete(
  client: SupabaseTypedClient,
  userId: string,
  params: {
    file: File;
    title: string;
    artist?: string | null;
    bpm?: number | null;
    movementTags?: string[];
    moodTags?: string[];
  }
): Promise<MusicTrackRecord> {
  assertUploadedMp3MimeAndSize(params.file.type, params.file.size, params.file.name);
  const safeName = sanitizeUploadedMp3Filename(params.file.name);

  const normalizedDraft = normalizeUploadedMp3MusicTrackForm({
    title: params.title,
    artist: params.artist,
    bpm: params.bpm ?? null,
    movementTags: params.movementTags,
    moodTags: params.moodTags,
    storagePath: null,
  });

  const track = await createMusicTrack(client, userId, normalizedDraft);

  const storagePath = buildMusicTrackMp3Path({
    athleteId: userId,
    trackId: track.id,
    filename: safeName,
  });
  assertMusicTrackStoragePathMatchesUpload(storagePath, userId, track.id);

  const contentType =
    params.file.type && params.file.type.trim() !== ""
      ? params.file.type
      : "audio/mpeg";

  try {
    await uploadMusicTrackMp3Object(client, storagePath, params.file, contentType);
  } catch (err) {
    await deleteMusicTrack(client, track.id).catch(() => {});
    throw err instanceof Error ? err : new Error("Upload failed.");
  }

  try {
    return await updateMusicTrack(client, track.id, { storage_path: storagePath });
  } catch (err) {
    await removeMusicTrackMp3Object(client, storagePath).catch(() => {});
    await deleteMusicTrack(client, track.id).catch(() => {});
    throw err instanceof Error ? err : new Error("Unable to save track.");
  }
}

export async function removeUploadedMp3ObjectIfPresent(
  client: SupabaseTypedClient,
  row: Pick<MusicTrackRecord, "provider" | "storage_path">
): Promise<void> {
  if (row.provider !== "uploaded_mp3" || !row.storage_path) return;
  await removeMusicTrackMp3Object(client, row.storage_path);
}
