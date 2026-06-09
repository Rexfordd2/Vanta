import { describe, expect, it } from "vitest";
import {
  buildLiveCaptureFile,
  canonicalizeRecordedVideoMime,
  recordedVideoFileExtension,
} from "@/lib/capture/media-recorder";
import { validateVideoUploadFile } from "@/lib/uploads/upload-validation";

describe("media-recorder upload compatibility", () => {
  it("canonicalizes codec-qualified WebM for storage validation", () => {
    expect(canonicalizeRecordedVideoMime("video/webm;codecs=vp9")).toBe("video/webm");
    expect(canonicalizeRecordedVideoMime("video/webm;codecs=vp8")).toBe("video/webm");
  });

  it("maps recorded MIME types to accepted file extensions", () => {
    expect(recordedVideoFileExtension("video/webm;codecs=vp9")).toBe("webm");
    expect(recordedVideoFileExtension("video/mp4")).toBe("mp4");
  });

  it("buildLiveCaptureFile produces a validated upload file", () => {
    const file = buildLiveCaptureFile(
      [new Blob(["mock"], { type: "video/webm;codecs=vp9" })],
      "video/webm;codecs=vp9"
    );
    expect(file.name).toBe("live-capture.webm");
    expect(file.type).toBe("video/webm");

    const validation = validateVideoUploadFile(file);
    expect(validation.ok).toBe(true);
    if (validation.ok) {
      expect(validation.resolvedMime).toBe("video/webm");
    }
  });
});
