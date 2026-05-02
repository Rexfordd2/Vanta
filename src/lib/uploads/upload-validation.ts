export const ACCEPTED_VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-msvideo",
] as const;

export const MAX_VIDEO_SIZE_BYTES = 200 * 1024 * 1024;
export const MAX_VIDEO_SIZE_LABEL = "200 MB";

export type VideoUploadValidationError = "missing_file" | "invalid_type" | "too_large";

export type VideoUploadValidationResult =
  | { ok: true }
  | { ok: false; error: VideoUploadValidationError };

export function isAcceptedVideoMimeType(mime: string | null | undefined): boolean {
  if (!mime) return false;
  const normalized = mime.trim().toLowerCase();
  return ACCEPTED_VIDEO_MIME_TYPES.includes(
    normalized as (typeof ACCEPTED_VIDEO_MIME_TYPES)[number]
  );
}

export function validateVideoUploadFile(file: File | null | undefined): VideoUploadValidationResult {
  if (!file) {
    return { ok: false, error: "missing_file" };
  }

  if (!isAcceptedVideoMimeType(file.type)) {
    return { ok: false, error: "invalid_type" };
  }

  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    return { ok: false, error: "too_large" };
  }

  return { ok: true };
}
