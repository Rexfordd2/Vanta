import type { SupabaseTypedClient } from "./types";
import { getRepThumbnailsBucket, getRepVideosBucket } from "./env";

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
