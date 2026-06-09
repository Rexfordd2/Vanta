/**
 * Grade Clip Flow Tests
 *
 * Covers:
 *   1. MIME validation — allowed types
 *   2. MIME validation — unsupported types
 *   3. MIME validation — empty file.type + extension fallback
 *   4. MIME validation — file too large
 *   5. upload-errors classifyUploadFailure
 *   6. getUploadFailureMessage copy
 *   7. Media recorder module — getLiveCaptureErrorMessage
 *   8. Nav item — Grade Clip points to /app/grade
 */

import { describe, expect, it } from "vitest";
import {
  validateVideoUploadFile,
  isAcceptedVideoMimeType,
  resolveVideoMimeType,
  MAX_VIDEO_SIZE_BYTES,
} from "@/lib/uploads/upload-validation";
import {
  classifyUploadFailure,
  getUploadFailureMessage,
} from "@/lib/uploads/upload-errors";
import { UploadError } from "@/lib/supabase/upload-client";
import { getLiveCaptureErrorMessage } from "@/lib/capture/media-recorder";
import { BRAND } from "@/config/brand";

// ─── 1. Allowed MIME types ─────────────────────────────────────────────────────

describe("validateVideoUploadFile — allowed types", () => {
  const cases = [
    { type: "video/mp4", ext: "clip.mp4" },
    { type: "video/quicktime", ext: "clip.mov" },
    { type: "video/webm", ext: "clip.webm" },
  ];

  for (const { type, ext } of cases) {
    it(`accepts ${type}`, () => {
      const file = new File(["x"], ext, { type });
      const result = validateVideoUploadFile(file);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.resolvedMime).toBe(type);
      }
    });
  }

  it("rejects .avi / video/x-msvideo (not in rep-videos allowed_mime_types)", () => {
    const file = new File(["x"], "clip.avi", { type: "video/x-msvideo" });
    const result = validateVideoUploadFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("invalid_type");
  });
});

// ─── 2. Unsupported MIME types ─────────────────────────────────────────────────

describe("validateVideoUploadFile — unsupported types", () => {
  const cases = [
    { type: "image/jpeg", name: "photo.jpg" },
    { type: "application/pdf", name: "doc.pdf" },
    { type: "audio/mpeg", name: "song.mp3" },
    { type: "text/plain", name: "notes.txt" },
  ];

  for (const { type, name } of cases) {
    it(`rejects ${type}`, () => {
      const file = new File(["x"], name, { type });
      const result = validateVideoUploadFile(file);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("invalid_type");
      }
    });
  }
});

// ─── 3. Extension fallback when file.type is empty ────────────────────────────

describe("resolveVideoMimeType — extension fallback", () => {
  it("resolves .mp4 extension when type is empty", () => {
    const file = new File(["x"], "clip.mp4", { type: "" });
    expect(resolveVideoMimeType(file)).toBe("video/mp4");
  });

  it("resolves .mov extension when type is empty", () => {
    const file = new File(["x"], "clip.mov", { type: "" });
    expect(resolveVideoMimeType(file)).toBe("video/quicktime");
  });

  it("resolves .webm extension when type is empty", () => {
    const file = new File(["x"], "clip.webm", { type: "" });
    expect(resolveVideoMimeType(file)).toBe("video/webm");
  });

  it("returns null for .3gp (not allowed by rep-videos bucket)", () => {
    const file = new File(["x"], "clip.3gp", { type: "" });
    expect(resolveVideoMimeType(file)).toBeNull();
  });

  it("returns null for unknown extension with empty type", () => {
    const file = new File(["x"], "mystery.xyz", { type: "" });
    expect(resolveVideoMimeType(file)).toBeNull();
  });

  it("validates successfully using extension fallback", () => {
    const file = new File(["x"], "video.mp4", { type: "" });
    const result = validateVideoUploadFile(file);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.resolvedMime).toBe("video/mp4");
    }
  });

  it("rejects unknown extension even with empty type", () => {
    const file = new File(["x"], "file.xyz", { type: "" });
    const result = validateVideoUploadFile(file);
    expect(result.ok).toBe(false);
  });
});

// ─── 4. File size validation ───────────────────────────────────────────────────

describe("validateVideoUploadFile — file size", () => {
  it("rejects files larger than MAX_VIDEO_SIZE_BYTES", () => {
    const oversized = new File([new ArrayBuffer(1)], "big.mp4", { type: "video/mp4" });
    Object.defineProperty(oversized, "size", { value: MAX_VIDEO_SIZE_BYTES + 1 });
    const result = validateVideoUploadFile(oversized);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("too_large");
    }
  });

  it("accepts files at exactly the size limit", () => {
    const exactly = new File([new ArrayBuffer(1)], "ok.mp4", { type: "video/mp4" });
    Object.defineProperty(exactly, "size", { value: MAX_VIDEO_SIZE_BYTES });
    const result = validateVideoUploadFile(exactly);
    expect(result.ok).toBe(true);
  });
});

// ─── 5. classifyUploadFailure ──────────────────────────────────────────────────

describe("classifyUploadFailure", () => {
  it("maps not_authenticated UploadError to auth_expired", () => {
    const err = new UploadError("not_authenticated", "msg");
    expect(classifyUploadFailure(err)).toBe("auth_expired");
  });

  it("maps permission_denied UploadError to permission_denied", () => {
    const err = new UploadError("permission_denied", "msg");
    expect(classifyUploadFailure(err)).toBe("permission_denied");
  });

  it("maps file_too_large UploadError to too_large", () => {
    const err = new UploadError("file_too_large", "msg");
    expect(classifyUploadFailure(err)).toBe("too_large");
  });

  it("maps bucket_missing UploadError to bucket_missing", () => {
    const err = new UploadError("bucket_missing", "msg");
    expect(classifyUploadFailure(err)).toBe("bucket_missing");
  });

  it("maps Error with 'not authenticated' to auth_expired", () => {
    const err = new Error("not authenticated");
    expect(classifyUploadFailure(err)).toBe("auth_expired");
  });

  it("maps Error with 'unable to create rep capture' to phase1_failed", () => {
    const err = new Error("unable to create rep capture");
    expect(classifyUploadFailure(err)).toBe("phase1_failed");
  });

  it("maps Error with unable to save upload to database to database_failed", () => {
    const err = new Error("Unable to save upload to database: mock");
    expect(classifyUploadFailure(err)).toBe("database_failed");
  });

  it("maps Error with write rep analysis to analysis_failed", () => {
    const err = new Error("Unable to write rep analysis");
    expect(classifyUploadFailure(err)).toBe("analysis_failed");
  });

  it("falls through to upload_failed for unknown error", () => {
    expect(classifyUploadFailure(new Error("weird thing happened"))).toBe("upload_failed");
  });
});

// ─── 6. getUploadFailureMessage — copy spot check ─────────────────────────────

describe("getUploadFailureMessage", () => {
  it("invalid_type message mentions MP4, MOV, WebM", () => {
    const msg = getUploadFailureMessage("invalid_type");
    expect(msg).toMatch(/mp4/i);
    expect(msg).toMatch(/mov|quicktime/i);
    expect(msg).toMatch(/webm/i);
  });

  it("too_large mentions the size limit", () => {
    const msg = getUploadFailureMessage("too_large");
    expect(msg).toMatch(/150\s*MiB/i);
  });

  it("database_failed message is user-facing", () => {
    const msg = getUploadFailureMessage("database_failed");
    expect(msg.length).toBeGreaterThan(15);
    expect(msg.toLowerCase()).toMatch(/save|database|try again/);
  });

  it("auth_expired mentions signing in", () => {
    const msg = getUploadFailureMessage("auth_expired");
    expect(msg.toLowerCase()).toMatch(/session|sign in/);
  });

  it("upload_failed is non-empty and user-facing", () => {
    const msg = getUploadFailureMessage("upload_failed");
    expect(msg.length).toBeGreaterThan(10);
  });
});

// ─── 7. getLiveCaptureErrorMessage — coverage ─────────────────────────────────

describe("getLiveCaptureErrorMessage", () => {
  const codes = [
    "media_recorder_unsupported",
    "camera_permission_denied",
    "camera_not_found",
    "camera_unavailable",
    "record_failed",
  ] as const;

  for (const code of codes) {
    it(`returns a non-empty message for code "${code}"`, () => {
      const msg = getLiveCaptureErrorMessage(code);
      expect(typeof msg).toBe("string");
      expect(msg.length).toBeGreaterThan(10);
    });
  }

  it("unsupported message suggests uploading instead", () => {
    const msg = getLiveCaptureErrorMessage("media_recorder_unsupported");
    expect(msg.toLowerCase()).toMatch(/upload/);
  });

  it("camera_permission_denied message mentions permissions", () => {
    const msg = getLiveCaptureErrorMessage("camera_permission_denied");
    expect(msg.toLowerCase()).toMatch(/permission/);
  });
});

// ─── 8. Nav brand config — Grade Clip ─────────────────────────────────────────

describe("BRAND nav — Grade Clip label", () => {
  it("athlete nav has grade label", () => {
    expect(BRAND.nav.athlete.grade).toBeTruthy();
    expect(BRAND.nav.athlete.grade.toLowerCase()).toMatch(/grade/);
  });
});

// ─── 9. isAcceptedVideoMimeType ────────────────────────────────────────────────

describe("isAcceptedVideoMimeType", () => {
  it("returns false for null", () => {
    expect(isAcceptedVideoMimeType(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isAcceptedVideoMimeType(undefined)).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isAcceptedVideoMimeType("")).toBe(false);
  });

  it("returns true for video/mp4", () => {
    expect(isAcceptedVideoMimeType("video/mp4")).toBe(true);
  });

  it("returns true with extra whitespace", () => {
    expect(isAcceptedVideoMimeType("  video/webm  ")).toBe(true);
  });

  it("accepts codec-qualified WebM MIME types", () => {
    expect(isAcceptedVideoMimeType("video/webm;codecs=vp9")).toBe(true);
    const file = new File(["x"], "live-capture.webm", {
      type: "video/webm;codecs=vp8",
    });
    const result = validateVideoUploadFile(file);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.resolvedMime).toBe("video/webm");
    }
  });

  it("returns true case-insensitively", () => {
    expect(isAcceptedVideoMimeType("VIDEO/MP4")).toBe(true);
  });
});
