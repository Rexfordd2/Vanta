/**
 * Browser live capture utilities — MediaRecorder wrapper.
 *
 * Produces a File that feeds directly into the existing three-phase upload
 * pipeline (createRepCaptureAction → uploadRepVideoWithProgress →
 * analyzeRepAction). All output is WebM when the browser supports it, which
 * matches the ACCEPTED_VIDEO_MIME_TYPES list. When MediaRecorder is not
 * available (Safari < 14.1, some WebViews) the caller receives an explicit
 * error code rather than a silent failure.
 */

import {
  normalizeAcceptedVideoMimeType,
  stripVideoMimeParameters,
} from "@/lib/uploads/upload-validation";
import { captureDebug, captureDebugError } from "@/lib/capture/capture-debug";

/** Preferred MIME types in priority order. */
const PREFERRED_MIME_TYPES = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
  "video/mp4",
];

/** Canonical MIME stored on uploads (codec parameters stripped). */
export function canonicalizeRecordedVideoMime(mimeType: string): string {
  return (
    normalizeAcceptedVideoMimeType(mimeType) ??
    normalizeAcceptedVideoMimeType(stripVideoMimeParameters(mimeType)) ??
    "video/webm"
  );
}

/** File extension for a recorded clip, aligned with Supabase bucket accept list. */
export function recordedVideoFileExtension(mimeType: string): "webm" | "mp4" {
  const canonical = canonicalizeRecordedVideoMime(mimeType);
  return canonical === "video/mp4" ? "mp4" : "webm";
}

/** Builds a processing-compatible File from MediaRecorder chunks. */
export function buildLiveCaptureFile(chunks: Blob[], mimeType: string): File {
  const uploadMime = canonicalizeRecordedVideoMime(mimeType);
  const ext = recordedVideoFileExtension(uploadMime);
  const blob = new Blob(chunks, { type: uploadMime });
  return new File([blob], `live-capture.${ext}`, { type: uploadMime });
}

export type LiveCaptureErrorCode =
  | "media_recorder_unsupported"
  | "camera_permission_denied"
  | "camera_not_found"
  | "camera_unavailable"
  | "record_failed";

export class LiveCaptureError extends Error {
  readonly code: LiveCaptureErrorCode;
  constructor(code: LiveCaptureErrorCode, message: string) {
    super(message);
    this.name = "LiveCaptureError";
    this.code = code;
  }
}

export interface LiveCaptureSession {
  /** The active MediaStream (held for preview). */
  stream: MediaStream;
  /** MIME type the recorder is using (browser-reported once recording starts). */
  readonly mimeType: string;
  /** Start recording. Throws LiveCaptureError if already started. */
  start(): void;
  /** Stop recording and return the captured File. */
  stop(): Promise<File>;
  /** Release camera tracks without capturing. */
  release(): void;
}

export interface LiveCaptureOptions {
  includeAudio?: boolean;
}

/**
 * Picks the first supported MIME type from the preference list.
 * Returns "video/webm" as a label fallback when the browser doesn't
 * implement MediaRecorder.isTypeSupported or supports none of the list.
 * Do not pass this fallback to the MediaRecorder constructor; use
 * resolveRecorderMimeType() for that.
 */
export function pickSupportedRecordingMime(): string {
  return resolveRecorderMimeType() ?? "video/webm";
}

/**
 * Returns the first preferred MIME type the browser says it can record, or
 * null when none is supported (or isTypeSupported is missing). A null result
 * means the recorder should be built without a mimeType so the browser picks
 * its own container (iOS Safari records MP4 this way).
 */
export function resolveRecorderMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  if (typeof MediaRecorder.isTypeSupported !== "function") return null;
  for (const mime of PREFERRED_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Some WebViews throw on unknown types; keep looking.
    }
  }
  return null;
}

/**
 * Requests camera + microphone access and returns a LiveCaptureSession.
 * The session exposes start() / stop() / release() for the UI layer.
 *
 * Errors are thrown as LiveCaptureError so the caller can map them to
 * readable athlete-facing messages without inspecting raw DOMException names.
 */
export async function requestLiveCaptureSession(
  options: LiveCaptureOptions = {}
): Promise<LiveCaptureSession> {
  if (typeof MediaRecorder === "undefined" || typeof navigator === "undefined") {
    throw new LiveCaptureError(
      "media_recorder_unsupported",
      "Live capture is not supported in this browser. Upload a video file instead."
    );
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: options.includeAudio === true,
    });
  } catch (err) {
    const name = err instanceof Error ? (err as { name?: string }).name ?? "" : "";
    captureDebugError("camera_permission_denied", err, { name });
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      throw new LiveCaptureError(
        "camera_permission_denied",
        "Camera permission denied. Allow camera access in your browser settings and try again."
      );
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      throw new LiveCaptureError(
        "camera_not_found",
        "No camera found on this device. Upload a video file instead."
      );
    }
    throw new LiveCaptureError(
      "camera_unavailable",
      "Camera is unavailable. Close other apps using the camera and try again."
    );
  }

  const requestedMime = resolveRecorderMimeType();
  captureDebug("camera_stream_acquired", { mimeType: requestedMime ?? "browser_default" });
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let started = false;
  let released = false;
  let recordedMime = requestedMime ?? "video/webm";

  const stopTracks = () => {
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // Track already ended.
      }
    });
  };

  const finish = (): File => buildLiveCaptureFile(chunks, recordedMime);

  return {
    stream,
    get mimeType() {
      return recordedMime;
    },

    start() {
      if (started) return;
      if (released) {
        throw new LiveCaptureError(
          "record_failed",
          "The camera was closed. Start the camera again to record."
        );
      }
      chunks = [];
      try {
        recorder = requestedMime
          ? new MediaRecorder(stream, { mimeType: requestedMime })
          : new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        recorder.start(100); // 100 ms timeslice for incremental data
      } catch (err) {
        captureDebugError("recorder_start_failed", err, {
          mimeType: requestedMime ?? "browser_default",
        });
        recorder = null;
        throw new LiveCaptureError(
          "record_failed",
          "Recording could not start on this browser. Upload a video file instead."
        );
      }
      started = true;
      if (recorder.mimeType) recordedMime = recorder.mimeType;
    },

    stop(): Promise<File> {
      return new Promise((resolve, reject) => {
        const activeRecorder = recorder;
        if (!activeRecorder || !started) {
          reject(
            new LiveCaptureError("record_failed", "Recording was not started.")
          );
          return;
        }

        const settle = () => {
          stopTracks();
          if (chunks.length === 0) {
            reject(
              new LiveCaptureError(
                "record_failed",
                "Recording produced no data. Try again or upload a file."
              )
            );
            return;
          }
          resolve(finish());
        };

        if (activeRecorder.state === "inactive") {
          // Already stopped (track ended, browser stopped it): onstop will not fire again.
          settle();
          return;
        }

        activeRecorder.onstop = settle;
        activeRecorder.onerror = () => {
          stopTracks();
          reject(
            new LiveCaptureError(
              "record_failed",
              "Recording failed. Try again or upload a video file."
            )
          );
        };

        try {
          activeRecorder.stop();
        } catch (err) {
          captureDebugError("recorder_stop_failed", err);
          settle();
        }
      });
    },

    release() {
      released = true;
      const activeRecorder = recorder;
      recorder = null;
      if (activeRecorder) {
        activeRecorder.ondataavailable = null;
        activeRecorder.onstop = null;
        activeRecorder.onerror = null;
        if (activeRecorder.state !== "inactive") {
          try {
            activeRecorder.stop();
          } catch {
            // Already stopping.
          }
        }
      }
      stopTracks();
    },
  };
}

/**
 * Maps a LiveCaptureError code to a short athlete-facing message.
 */
export function getLiveCaptureErrorMessage(code: LiveCaptureErrorCode): string {
  switch (code) {
    case "media_recorder_unsupported":
      return "Live recording is not supported in this browser. Upload an MP4, MOV, or WebM file instead.";
    case "camera_permission_denied":
      return "Camera access denied. Check your browser permissions and try again.";
    case "camera_not_found":
      return "No camera found. Upload a video file instead.";
    case "camera_unavailable":
      return "Camera is busy or unavailable. Try again or upload a file.";
    case "record_failed":
      return "Recording failed. Try again or upload a video file.";
  }
}
