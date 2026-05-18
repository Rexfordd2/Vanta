import type { SupabaseTypedClient } from "./types";
import { getMusicTracksBucket, getRepThumbnailsBucket, getRepVideosBucket } from "./env";

export interface RepMediaPathInput {
  athleteId: string;
  sessionId: string;
  repId: string;
  filename: string;
}

export interface UploadRepMediaInput extends RepMediaPathInput {
  body: File | Blob | ArrayBuffer | ArrayBufferView | string;
  contentType: string;
  upsert?: boolean;
}

function sanitizeFilename(filename: string): string {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "-").toLowerCase();
}

export function buildRepVideoPath(input: RepMediaPathInput): string {
  return [
    input.athleteId,
    input.sessionId,
    input.repId,
    sanitizeFilename(input.filename),
  ].join("/");
}

export function buildRepThumbnailPath(input: RepMediaPathInput): string {
  return [
    input.athleteId,
    input.sessionId,
    input.repId,
    "thumbnail",
    sanitizeFilename(input.filename),
  ].join("/");
}

export async function uploadRepVideo(
  client: SupabaseTypedClient,
  input: UploadRepMediaInput
) {
  const bucket = getRepVideosBucket();
  const path = buildRepVideoPath(input);
  const { data, error } = await client.storage.from(bucket).upload(path, input.body, {
    contentType: input.contentType,
    upsert: input.upsert ?? false,
  });

  if (error) {
    throw error;
  }

  return {
    bucket,
    path,
    object: data,
  };
}

export async function uploadRepThumbnail(
  client: SupabaseTypedClient,
  input: UploadRepMediaInput
) {
  const bucket = getRepThumbnailsBucket();
  const path = buildRepThumbnailPath(input);
  const { data, error } = await client.storage.from(bucket).upload(path, input.body, {
    contentType: input.contentType,
    upsert: input.upsert ?? false,
  });

  if (error) {
    throw error;
  }

  return {
    bucket,
    path,
    object: data,
  };
}

export async function createRepVideoSignedUrl(
  client: SupabaseTypedClient,
  path: string,
  expiresInSeconds = 60 * 15
) {
  const { data, error } = await client.storage
    .from(getRepVideosBucket())
    .createSignedUrl(path, expiresInSeconds);

  if (error) {
    throw error;
  }

  return data.signedUrl;
}

/** JSON sidecar path alongside the rep video object (browser or worker uploads pose samples). */
export function buildRepPoseSidecarPath(videoStoragePath: string): string {
  return `${videoStoragePath}.pose.json`;
}

export async function createRepThumbnailSignedUrl(
  client: SupabaseTypedClient,
  path: string,
  expiresInSeconds = 60 * 15
) {
  const { data, error } = await client.storage
    .from(getRepThumbnailsBucket())
    .createSignedUrl(path, expiresInSeconds);

  if (error) {
    throw error;
  }

  return data.signedUrl;
}

export function buildMusicTrackMp3Path(params: {
  athleteId: string;
  trackId: string;
  filename: string;
}): string {
  const stem = params.filename.replace(/\.[^.]+$/, "") || "track";
  const safeStem = sanitizeFilename(stem);
  const name = `${safeStem}.mp3`;
  return [params.athleteId, params.trackId, name].join("/");
}

export async function uploadMusicTrackMp3Object(
  client: SupabaseTypedClient,
  storagePath: string,
  body: File | Blob | ArrayBuffer | ArrayBufferView,
  contentType: string
) {
  const bucket = getMusicTracksBucket();
  const { data, error } = await client.storage.from(bucket).upload(storagePath, body, {
    contentType,
    upsert: false,
  });
  if (error) {
    throw error;
  }
  return { bucket, path: storagePath, object: data };
}

export async function removeMusicTrackMp3Object(
  client: SupabaseTypedClient,
  storagePath: string
): Promise<void> {
  const bucket = getMusicTracksBucket();
  const { error } = await client.storage.from(bucket).remove([storagePath]);
  if (error) {
    throw error;
  }
}

export async function createMusicTrackMp3SignedUrl(
  client: SupabaseTypedClient,
  storagePath: string,
  expiresInSeconds = 60
) {
  const { data, error } = await client.storage
    .from(getMusicTracksBucket())
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error) {
    throw error;
  }

  return data.signedUrl;
}
