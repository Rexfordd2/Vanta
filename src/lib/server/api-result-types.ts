/**
 * Standard envelope for API routes and server actions exposed to the client.
 * Never put secrets, stack traces, or raw provider errors in `message` / `details`.
 */

export const APP_ERROR_CODES = [
  "VIDEO_UPLOAD_FAILED",
  "VIDEO_STORAGE_FAILED",
  "VIDEO_DB_RECORD_FAILED",
  "VIDEO_PROCESSING_FAILED",
  "VIDEO_GRADING_FAILED",
  "SPOTIFY_AUTH_FAILED",
  "SPOTIFY_SEARCH_FAILED",
  "SPOTIFY_BPM_UNAVAILABLE",
  "UNAUTHORIZED",
  "VALIDATION_ERROR",
  "RATE_LIMITED",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export type PublicApiError = {
  code: AppErrorCode;
  message: string;
  details?: Record<string, unknown>;
};

export type ApiSuccess<T> = { success: true; data: T };
export type ApiFailure = { success: false; error: PublicApiError };
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

/** User-safe default copy per code (English). */
export const FRIENDLY_MESSAGES: Record<AppErrorCode, string> = {
  VIDEO_UPLOAD_FAILED:
    "We couldn’t upload your video. Check your connection and try again.",
  VIDEO_STORAGE_FAILED:
    "Your video reached us but couldn’t be stored. Try again in a moment.",
  VIDEO_DB_RECORD_FAILED:
    "We couldn’t save your rep to your account. Try again, then contact support if it continues.",
  VIDEO_PROCESSING_FAILED:
    "We couldn’t finish processing your clip. Try again from the processing screen.",
  VIDEO_GRADING_FAILED:
    "We couldn’t finish grading this rep. Try again or film with clearer lighting.",
  SPOTIFY_AUTH_FAILED:
    "Music search isn’t available right now (connection to Spotify failed). Try again shortly.",
  SPOTIFY_SEARCH_FAILED:
    "We couldn’t search Spotify. Try a different query or again in a moment.",
  SPOTIFY_BPM_UNAVAILABLE:
    "Track found, but tempo (BPM) couldn’t be detected automatically. You can enter BPM manually.",
  UNAUTHORIZED: "Sign in again to continue.",
  VALIDATION_ERROR: "Some information looks incorrect. Check your input and try again.",
  RATE_LIMITED: "Too many requests. Try again in a moment.",
};

export function apiOk<T>(data: T): ApiSuccess<T> {
  return { success: true, data };
}

export function apiFail(
  code: AppErrorCode,
  message: string,
  details?: Record<string, unknown>
): ApiFailure {
  return {
    success: false,
    error: {
      code,
      message,
      ...(details && Object.keys(details).length > 0 ? { details } : {}),
    },
  };
}
