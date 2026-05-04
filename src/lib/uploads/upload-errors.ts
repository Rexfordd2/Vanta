import { UploadError } from "@/lib/supabase/upload-client";
import { MAX_VIDEO_SIZE_LABEL } from "./upload-validation";

export type UploadFailureReason =
  | "invalid_type"
  | "too_large"
  | "upload_failed"
  | "phase1_failed"
  | "missing_movement"
  | "record_failed"
  | "auth_expired"
  | "permission_denied"
  | "missing_config"
  | "bucket_missing";

function normalizeErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "";
  return error.message.toLowerCase();
}

export function classifyUploadFailure(error: unknown): UploadFailureReason {
  if (error instanceof UploadError) {
    if (error.code === "not_authenticated") return "auth_expired";
    if (error.code === "permission_denied") return "permission_denied";
    if (error.code === "file_too_large") return "too_large";
    if (error.code === "missing_config") return "missing_config";
    if (error.code === "bucket_missing") return "bucket_missing";
    return "upload_failed";
  }

  const message = normalizeErrorMessage(error);

  if (message.includes("not authenticated") || message.includes("jwt")) {
    return "auth_expired";
  }
  if (message.includes("missing required environment variable")) {
    return "missing_config";
  }
  if (message.includes("bucket not found") || message.includes("the resource was not found")) {
    return "bucket_missing";
  }
  if (message.includes("row-level security") || message.includes("storage policy")) {
    return "permission_denied";
  }
  if (message.includes("phase 1 failed") || message.includes("unable to create rep capture")) {
    return "phase1_failed";
  }

  return "upload_failed";
}

export function getUploadFailureMessage(reason: UploadFailureReason): string {
  if (reason === "invalid_type") {
    return "Upload MP4, MOV, or WebM. Other formats are not supported.";
  }
  if (reason === "too_large") {
    return `File too large. Maximum upload size is ${MAX_VIDEO_SIZE_LABEL}.`;
  }
  if (reason === "auth_expired") {
    return "Your session expired. Refresh and sign in again before uploading.";
  }
  if (reason === "permission_denied") {
    return "Upload blocked. Contact support — storage permissions may need a fix.";
  }
  if (reason === "missing_config") {
    return "Upload is unavailable on this deployment. Contact support.";
  }
  if (reason === "bucket_missing") {
    return "Storage is not configured. Contact support.";
  }
  if (reason === "phase1_failed") {
    return "Could not start the upload. Try again, then contact support if it repeats.";
  }
  if (reason === "record_failed") {
    return "Could not run a score without a clip. Try again or upload a video.";
  }
  if (reason === "missing_movement") {
    return "Select a movement before uploading.";
  }
  return "Upload failed. Check your connection and try again.";
}
