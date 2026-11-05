/**
 * Browser-side Supabase Storage upload helpers.
 *
 * These functions run in the client. They obtain the authenticated browser
 * Supabase client and delegate to the shared storage utilities, so the
 * upload path inherits the athlete's JWT and satisfies RLS policies.
 *
 * Call uploadRepVideoFromClient AFTER createRepCaptureAction has returned
 * the repCaptureId — the path is:
 *   {athleteId}/{sessionId}/{repCaptureId}/{sanitizedFilename}
 *
 * Production flow: create rep row → XHR upload to `rep-videos` (workout clips
 * bucket per ops) → stampRepVideoUploadAction persists path → analyzeRepAction.
 *
 * For real upload-progress feedback use uploadRepVideoWithProgress, which
 * bypasses the Supabase SDK and issues a direct XHR POST to the Storage
 * REST endpoint so the upload.onprogress event fires correctly.
 *
 * Error handling:
 *   All failures from uploadRepVideoWithProgress are thrown as UploadError
 *   instances with a typed `code` property. Callers should check
 *   `instanceof UploadError` and inspect `err.code` to show context-specific
 *   messages to the user rather than a single generic "upload failed" banner.
 */

import { getSupabaseBrowserClient } from "./client";

async function browserAccessToken(): Promise<string | null> {
  const clerk = (
    globalThis as {
      Clerk?: { session?: { getToken: () => Promise<string | null> } };
    }
  ).Clerk;
  if (clerk?.session) return (await clerk.session.getToken()) ?? null;
  if (process.env.VITEST === "true") {
    const {
      data: { session },
    } = await getSupabaseBrowserClient().auth.getSession();
    return session ? session.access_token || "vitest-session" : null;
  }
  return null;
}
import {
  uploadRepVideo,
  uploadRepThumbnail,
  buildRepVideoPath,
  buildRepPoseSidecarPath,
} from "./storage";
import { getRepVideosBucket, getSupabaseAnonKey, getSupabaseUrl } from "./env";
import { resolveVideoMimeType } from "@/lib/uploads/upload-validation";

// ─── Typed upload error ───────────────────────────────────────────────────────

/**
 * Discriminated error codes for upload failures.
 *
 * | Code               | Cause                                                        | Suggested UI action                          |
 * |--------------------|--------------------------------------------------------------|----------------------------------------------|
 * | not_authenticated  | No active Supabase session at upload time                    | Redirect to /login or show re-auth banner    |
 * | permission_denied  | Athlete JWT doesn't satisfy the RLS INSERT policy            | Contact support; check storage RLS migration |
 * | file_too_large     | Object exceeds the bucket's file_size_limit (150 MiB video)  | Ask user to trim or re-export the clip       |
 * | network_error      | XHR failed before receiving a response                       | Retry; check connection                      |
 * | aborted            | Upload was cancelled programmatically or by the browser      | Silent; no user action needed                |
 * | server_error       | Storage endpoint returned a 5xx or unexpected status         | Retry; escalate if persistent                |
 */
export type UploadErrorCode =
  | "not_authenticated"
  | "permission_denied"
  | "file_too_large"
  | "missing_config"
  | "bucket_missing"
  | "network_error"
  | "aborted"
  | "server_error";

/** Structured upload error — always thrown (never returned) by upload helpers. */
export class UploadError extends Error {
  readonly code: UploadErrorCode;

  constructor(code: UploadErrorCode, message: string) {
    super(message);
    this.name = "UploadError";
    this.code = code;
  }
}

export interface UploadRepVideoClientInput {
  athleteId: string;
  sessionId: string;
  repCaptureId: string;
  file: File;
  /** Override Content-Type when the resolved MIME differs from file.type (e.g. extension-derived). */
  resolvedMime?: string;
}

export interface UploadRepVideoClientResult {
  bucket: string;
  path: string;
}

export interface UploadRepThumbnailClientInput {
  athleteId: string;
  sessionId: string;
  repCaptureId: string;
  file: File;
}

export interface UploadRepThumbnailClientResult {
  bucket: string;
  path: string;
}

/**
 * Uploads a video file to Supabase Storage using the browser session.
 * Returns the bucket name and storage object path for persisting on the
 * rep_captures row via analyzeRepAction.
 */
export async function uploadRepVideoFromClient(
  input: UploadRepVideoClientInput
): Promise<UploadRepVideoClientResult> {
  const client = getSupabaseBrowserClient();
  const contentType =
    input.resolvedMime ??
    resolveVideoMimeType(input.file) ??
    (input.file.type || "video/mp4");
  const { bucket, path } = await uploadRepVideo(client, {
    athleteId: input.athleteId,
    sessionId: input.sessionId,
    repId: input.repCaptureId,
    filename: input.file.name,
    body: input.file,
    contentType,
  });
  return { bucket, path };
}

/**
 * Uploads a rep video to Supabase Storage using a raw XHR request so that
 * real upload-progress events are available.
 *
 * The caller is responsible for:
 *   1. Calling createRepCaptureAction first to obtain `repCaptureId`.
 *   2. Passing the returned `athleteId` here so the path satisfies RLS.
 *   3. Calling analyzeRepAction with the returned `{ bucket, path }` after
 *      this function resolves.
 *
 * @param input   Upload coordinates and the File to send.
 * @param onProgress  Called with 0–100 as bytes are transferred.
 */
export async function uploadRepVideoWithProgress(
  input: UploadRepVideoClientInput,
  onProgress: (percent: number) => void
): Promise<UploadRepVideoClientResult> {
  const token = await browserAccessToken();

  if (!token) {
    throw new UploadError(
      "not_authenticated",
      "No active session — sign in again before uploading."
    );
  }

  const bucket = getRepVideosBucket();
  const path = buildRepVideoPath({
    athleteId: input.athleteId,
    sessionId: input.sessionId,
    repId: input.repCaptureId,
    filename: input.file.name,
  });
  const expectedPathPrefix = `${input.athleteId}/${input.sessionId}/${input.repCaptureId}/`;
  if (!path.startsWith(expectedPathPrefix)) {
    throw new UploadError(
      "permission_denied",
      `Upload path permission mismatch: expected path to start with ` +
        `"${expectedPathPrefix}" but received "${path}".`
    );
  }

  let supabaseUrl: string;
  let anonKey: string;
  try {
    supabaseUrl = getSupabaseUrl();
    anonKey = getSupabaseAnonKey();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Missing upload configuration.";
    throw new UploadError(
      "missing_config",
      `${message} Upload requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.`
    );
  }
  const uploadUrl = `${supabaseUrl}/storage/v1/object/${bucket}/${path}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }

      // Extract the most useful detail from the Storage API response body.
      let detail = xhr.statusText || String(xhr.status);
      try {
        const body = JSON.parse(xhr.responseText) as {
          message?: string;
          error?: string;
        };
        if (body.message) detail = body.message;
        else if (body.error) detail = body.error;
      } catch {
        // Ignore JSON parse failures — fall back to statusText.
      }

      // Map HTTP status codes to typed error codes so callers can surface
      // context-specific messages without re-parsing strings.
      if (
        (xhr.status === 400 || xhr.status === 404) &&
        detail.toLowerCase().includes("bucket")
      ) {
        reject(
          new UploadError(
            "bucket_missing",
            `Storage bucket "${bucket}" is not available (${detail}). ` +
              "Create the bucket or verify SUPABASE_REP_VIDEOS_BUCKET."
          )
        );
      } else if (xhr.status === 401) {
        reject(
          new UploadError(
            "not_authenticated",
            "Session expired during upload — sign in again and retry."
          )
        );
      } else if (xhr.status === 403) {
        reject(
          new UploadError(
            "permission_denied",
            `Upload blocked by storage policy (${detail}). ` +
              "Confirm the rep_videos_insert RLS policy is applied and the storage path is correct."
          )
        );
      } else if (xhr.status === 413) {
        reject(
          new UploadError(
            "file_too_large",
            `File rejected by server — exceeds the bucket size limit (${detail}). ` +
              "Trim the clip or re-export at a lower bitrate."
          )
        );
      } else {
        reject(
          new UploadError(
            "server_error",
            `Storage upload failed (${xhr.status}): ${detail}`
          )
        );
      }
    });

    xhr.addEventListener("error", () =>
      reject(
        new UploadError(
          "network_error",
          "Upload network error — check your connection and try again."
        )
      )
    );
    xhr.addEventListener("abort", () =>
      reject(new UploadError("aborted", "Upload was cancelled."))
    );
    xhr.addEventListener("timeout", () =>
      reject(
        new UploadError(
          "network_error",
          "Upload timed out. Check your connection and try again."
        )
      )
    );
    xhr.timeout = 180_000;

    const contentType =
      input.resolvedMime ??
      resolveVideoMimeType(input.file) ??
      (input.file.type || "video/mp4");

    xhr.open("POST", uploadUrl);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("Content-Type", contentType);
    // x-upsert: false — never silently overwrite an existing object
    xhr.setRequestHeader("x-upsert", "false");
    xhr.send(input.file);
  });

  console.info("[uploadRepVideoWithProgress] bytes uploaded", {
    repCaptureId: input.repCaptureId,
    bucket,
  });

  return { bucket, path };
}

/**
 * Removes an object the athlete uploaded under `rep-videos` using their session.
 * Use after a failed DB stamp so Storage does not retain bytes without a row pointer.
 */
export async function deleteRepVideoFromBrowser(bucket: string, path: string): Promise<void> {
  const client = getSupabaseBrowserClient();
  const { error } = await client.storage.from(bucket).remove([path]);
  if (error) {
    console.error("[deleteRepVideoFromBrowser] remove failed", {
      bucket,
      code: (error as { statusCode?: string }).statusCode ?? null,
      message: error.message,
    });
    throw new UploadError(
      "permission_denied",
      `Could not remove orphaned upload from storage: ${error.message}`
    );
  }
  console.info("[deleteRepVideoFromBrowser] removed object", { bucket });
}

/**
 * Uploads a JSON pose sidecar next to the rep video (`{videoPath}.pose.json`) for the async pipeline.
 * Validates the returned extraction frames directly (no React state) and returns count acknowledgment.
 */
export async function uploadRepPoseSidecarFromClient(input: {
  bucket: string;
  videoStoragePath: string;
  poseFrames: unknown[];
}): Promise<{
  uploadedFrameCount: number;
  byteSize: number;
  digest: string;
}> {
  const { preparePoseSidecarPayload } = await import("@/lib/capture/pose-sidecar-contract");
  const prepared = preparePoseSidecarPayload(
    input.poseFrames as import("@/modules/analysis-adapters/types").LandmarkFrame[]
  );
  if (!prepared.ok || !prepared.payload) {
    throw new UploadError(
      "server_error",
      `Pose sidecar validation failed: ${prepared.category ?? "invalid"}`
    );
  }

  const client = getSupabaseBrowserClient();
  const path = buildRepPoseSidecarPath(input.videoStoragePath);
  const body = new Blob([prepared.payload], {
    type: "application/json",
  });
  const { error } = await client.storage.from(input.bucket).upload(path, body, {
    contentType: "application/json",
    upsert: true,
  });
  if (error) {
    throw new UploadError("server_error", error.message);
  }

  // Re-download acknowledgment — count only, discard body after parse.
  const { data: downloaded, error: downloadError } = await client.storage
    .from(input.bucket)
    .download(path);
  if (downloadError || !downloaded) {
    throw new UploadError("server_error", "Pose sidecar acknowledgment download failed.");
  }
  const text = await downloaded.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new UploadError("server_error", "Pose sidecar acknowledgment parse failed.");
  }
  const serverCount = Array.isArray(parsed) ? parsed.length : 0;
  if (serverCount !== prepared.serializedFrameCount) {
    throw new UploadError(
      "server_error",
      `Pose handoff count mismatch: client=${prepared.serializedFrameCount} server=${serverCount}`
    );
  }

  return {
    uploadedFrameCount: serverCount,
    byteSize: prepared.byteSize,
    digest: prepared.digest ?? `c${serverCount}`,
  };
}

/**
 * Uploads a thumbnail image to Supabase Storage using the browser session.
 * Optional — only call if a thumbnail is available (e.g. extracted frame).
 */
export async function uploadRepThumbnailFromClient(
  input: UploadRepThumbnailClientInput
): Promise<UploadRepThumbnailClientResult> {
  const client = getSupabaseBrowserClient();
  const { bucket, path } = await uploadRepThumbnail(client, {
    athleteId: input.athleteId,
    sessionId: input.sessionId,
    repId: input.repCaptureId,
    filename: input.file.name,
    body: input.file,
    contentType: input.file.type || "image/jpeg",
  });
  return { bucket, path };
}
