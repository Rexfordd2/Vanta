/** Server-side validation for athlete MP3 uploads (Phase 6D). No I/O. */

export const UPLOADED_MP3_MAX_BYTES = 20 * 1024 * 1024;

/** Some browsers send empty type for .mp3; extension must still be .mp3. */
export const UPLOADED_MP3_EXTENSIONS = [".mp3"] as const;

export function sanitizeUploadedMp3Filename(filename: string): string {
  if (filename.includes("..")) {
    throw new Error("Invalid file name.");
  }
  const base = filename.trim().split(/[/\\]/).pop() ?? "track";
  if (base.length === 0 || base === "." || base === "..") {
    throw new Error("Invalid file name.");
  }
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new Error("Invalid file name.");
  }
  const withExt = cleaned.endsWith(".mp3") ? cleaned : `${cleaned}.mp3`;
  if (withExt.length > 180) {
    throw new Error("File name is too long.");
  }
  return withExt;
}

export function assertUploadedMp3MimeAndSize(
  mimeType: string,
  byteSize: number,
  filenameForExtensionCheck: string
): void {
  if (!Number.isFinite(byteSize) || byteSize <= 0) {
    throw new Error("Invalid file.");
  }
  if (byteSize > UPLOADED_MP3_MAX_BYTES) {
    throw new Error("File is too large (max 20 MB).");
  }
  const lower = filenameForExtensionCheck.toLowerCase();
  if (!lower.endsWith(".mp3")) {
    throw new Error("Only MP3 audio is allowed.");
  }
  const mime = (mimeType ?? "").trim().toLowerCase();
  if (mime !== "" && mime !== "audio/mpeg" && mime !== "audio/mp3") {
    throw new Error("Only MP3 audio is allowed.");
  }
}

export function assertMusicTrackStoragePathMatchesUpload(
  path: string,
  ownerId: string,
  trackId: string
): void {
  if (path.length > 512 || path.length < 10) {
    throw new Error("Invalid storage path.");
  }
  if (path.includes("..") || path.startsWith("/")) {
    throw new Error("Invalid storage path.");
  }
  const prefix = `${ownerId}/${trackId}/`;
  if (!path.startsWith(prefix)) {
    throw new Error("Invalid storage path.");
  }
  const leaf = path.slice(prefix.length);
  if (!/^[a-z0-9._-]+\.mp3$/i.test(leaf)) {
    throw new Error("Invalid storage path.");
  }
}
