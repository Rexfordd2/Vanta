export const ACCEPTED_VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-msvideo",
] as const;

/**
 * Additional MIME types accepted for mobile / platform parity.
 * These are validated and uploaded but mapped to a stable Content-Type.
 */
const EXTENDED_MIME_TYPES = [
  "video/3gpp",
  "video/3gpp2",
  "video/mpeg",
] as const;

/**
 * Extension → canonical MIME type used as the XHR Content-Type header.
 * Covers cases where the OS returns an empty or opaque file.type (e.g.
 * some Android pickers, Windows, and certain PWA contexts).
 */
const EXTENSION_TO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  "3gpp": "video/3gpp",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
};

export const MAX_VIDEO_SIZE_BYTES = 200 * 1024 * 1024;
export const MAX_VIDEO_SIZE_LABEL = "200 MB";

export type VideoUploadValidationError = "missing_file" | "invalid_type" | "too_large";

export type VideoUploadValidationResult =
  | { ok: true; resolvedMime: string }
  | { ok: false; error: VideoUploadValidationError };

/** Returns the extension (lower-cased, without dot) from a filename. */
function fileExtension(name: string): string {
  const parts = name.split(".");
  return parts.length > 1 ? (parts.pop() ?? "").toLowerCase() : "";
}

/**
 * Resolves the effective MIME type for a file.
 *
 * Priority:
 *   1. file.type if non-empty and in the accept list.
 *   2. Extension-derived MIME if file.type is empty / unreliable.
 *   3. null when neither can be resolved to an accepted type.
 */
export function resolveVideoMimeType(file: File): string | null {
  const declared = file.type.trim().toLowerCase();

  if (declared) {
    const allAccepted = [
      ...ACCEPTED_VIDEO_MIME_TYPES,
      ...EXTENDED_MIME_TYPES,
    ] as string[];
    if (allAccepted.includes(declared)) return declared;
    return null;
  }

  // file.type is empty — fall back to extension
  const ext = fileExtension(file.name);
  return EXTENSION_TO_MIME[ext] ?? null;
}

export function isAcceptedVideoMimeType(mime: string | null | undefined): boolean {
  if (!mime) return false;
  const normalized = mime.trim().toLowerCase();
  const allAccepted = [
    ...ACCEPTED_VIDEO_MIME_TYPES,
    ...EXTENDED_MIME_TYPES,
  ] as string[];
  return allAccepted.includes(normalized);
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
