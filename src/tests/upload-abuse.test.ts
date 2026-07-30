/**
 * Upload abuse / validation unit coverage for MIME, size, and duration gates.
 */
import { describe, expect, it } from "vitest";
import {
  MAX_VIDEO_SIZE_BYTES,
  validateVideoUploadFile,
  resolveVideoMimeType,
} from "@/lib/uploads/upload-validation";
import { MAX_GRADE_CLIP_DURATION_SEC } from "@/lib/capture/pose-quality-gates";

function fakeFile(name: string, type: string, size: number): File {
  const blob = new Blob([new Uint8Array(Math.min(size, 16))], { type });
  const file = new File([blob], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("upload abuse gates", () => {
  it("rejects disallowed MIME / extension", () => {
    expect(validateVideoUploadFile(fakeFile("x.exe", "application/octet-stream", 100)).ok).toBe(
      false
    );
    expect(validateVideoUploadFile(fakeFile("x.avi", "video/avi", 100)).ok).toBe(false);
  });

  it("accepts mp4/mov/webm within size", () => {
    expect(validateVideoUploadFile(fakeFile("a.mp4", "video/mp4", 1024)).ok).toBe(true);
    expect(validateVideoUploadFile(fakeFile("a.mov", "video/quicktime", 1024)).ok).toBe(true);
    expect(validateVideoUploadFile(fakeFile("a.webm", "video/webm", 1024)).ok).toBe(true);
  });

  it("rejects oversized videos", () => {
    const res = validateVideoUploadFile(
      fakeFile("big.mp4", "video/mp4", MAX_VIDEO_SIZE_BYTES + 1)
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("too_large");
  });

  it("resolves MIME from extension when type empty", () => {
    expect(resolveVideoMimeType(fakeFile("clip.mp4", "", 100))).toBe("video/mp4");
  });

  it("documents max grade clip duration", () => {
    expect(MAX_GRADE_CLIP_DURATION_SEC).toBeLessThanOrEqual(90);
  });
});
