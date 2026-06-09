/**
 * Client-side validation must match Supabase Storage `rep-videos` bucket limits
 * (see supabase migrations: allowed_mime_types and file_size_limit).
 */

export const ACCEPTED_VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
] as const;

/**
 * `video/*` helps Mobile Safari and some Android pickers that omit a concrete `File.type`.
 */
export const VIDEO_FILE_INPUT_ACCEPT = (
  [...ACCEPTED_VIDEO_MIME_TYPES, "video/*"] as string[]
).join(",");

/**
 * Extension → canonical MIME type used as the XHR Content-Type header.
 * Covers cases where the OS returns an empty or opaque file.type (e.g.
 * some Android pickers, Windows, and certain PWA contexts).
 */
const EXTENSION_TO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

/** 150 MiB — matches `rep-videos` bucket file_size_limit in migrations. */
export const MAX_VIDEO_SIZE_BYTES = 157286400;
export const MAX_VIDEO_SIZE_LABEL = "150 MiB";

export type VideoUploadValidationError = "missing_file" | "invalid_type" | "too_large";

export type VideoUploadValidationResult =
  | { ok: true; resolvedMime: string }
  | { ok: false; error: VideoUploadValidationError };

/** Returns the extension (lower-cased, without dot) from a filename. */
function fileExtension(name: string): string {
  const parts = name.split(".");
  return parts.length > 1 ? (parts.pop() ?? "").toLowerCase() : "";
}

/** Strips codec/profile parameters (e.g. `video/webm;codecs=vp9` → `video/webm`). */
export function stripVideoMimeParameters(mime: string): string {
  return mime.split(";")[0]?.trim().toLowerCase() ?? "";
}

/**
 * Maps a declared MIME type (with optional parameters) to a bucket-accepted
 * canonical type, or null when unsupported.
 */
export function normalizeAcceptedVideoMimeType(
  mime: string | null | undefined
): string | null {
  if (!mime) return null;
  const base = stripVideoMimeParameters(mime);
  const allAccepted = [...ACCEPTED_VIDEO_MIME_TYPES] as string[];
  return allAccepted.includes(base) ? base : null;
}

/**
 * Resolves the effective MIME type for a file.
 *
 * Priority:
 *   1. file.type if non-empty and in the accept list (codec params stripped).
 *   2. Extension-derived MIME if file.type is empty / unreliable.
 *   3. null when neither can be resolved to an accepted type.
 */
export function resolveVideoMimeType(file: File): string | null {
  const declared = file.type.trim();
  if (declared) {
    const normalized = normalizeAcceptedVideoMimeType(declared);
    if (normalized) return normalized;
    if (declared.length > 0) return null;
  }

  const ext = fileExtension(file.name);
  return EXTENSION_TO_MIME[ext] ?? null;
}

export function isAcceptedVideoMimeType(mime: string | null | undefined): boolean {
  return normalizeAcceptedVideoMimeType(mime) != null;
}

export function validateVideoUploadFile(file: File | null | undefined): VideoUploadValidationResult {
  if (!file) {
    return { ok: false, error: "missing_file" };
  }

  const resolved = resolveVideoMimeType(file);
  if (!resolved) {
    return { ok: false, error: "invalid_type" };
  }

  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    return { ok: false, error: "too_large" };
  }

  return { ok: true, resolvedMime: resolved };
}
