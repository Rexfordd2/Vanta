import { describe, expect, it } from "vitest";
import {
  UPLOADED_MP3_MAX_BYTES,
  assertMusicTrackStoragePathMatchesUpload,
  assertUploadedMp3MimeAndSize,
  sanitizeUploadedMp3Filename,
} from "@/lib/music/uploaded-track-validation";

describe("uploaded-track-validation", () => {
  it("sanitizes file names", () => {
    expect(sanitizeUploadedMp3Filename("My Hit Song!!.mp3")).toBe("my-hit-song-.mp3");
  });

  it("rejects path segments in file name", () => {
    expect(() => sanitizeUploadedMp3Filename("../../etc.mp3")).toThrow("Invalid file name");
  });

  it("rejects non-mp3 extension", () => {
    expect(() => assertUploadedMp3MimeAndSize("audio/mpeg", 100, "x.wav")).toThrow(
      "Only MP3 audio"
    );
  });

  it("rejects wrong MIME", () => {
    expect(() => assertUploadedMp3MimeAndSize("video/mp4", 100, "x.mp3")).toThrow(
      "Only MP3 audio"
    );
  });

  it("allows empty MIME when extension is mp3", () => {
    expect(() => assertUploadedMp3MimeAndSize("", 100, "x.mp3")).not.toThrow();
  });

  it("rejects oversize files", () => {
    expect(() =>
      assertUploadedMp3MimeAndSize("audio/mpeg", UPLOADED_MP3_MAX_BYTES + 1, "x.mp3")
    ).toThrow("too large");
  });

  it("validates storage path prefix and leaf", () => {
    const uid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const tid = "bbbbbbbb-cccc-dddd-eeee-ffffffffffff";
    assertMusicTrackStoragePathMatchesUpload(`${uid}/${tid}/song.mp3`, uid, tid);
    expect(() =>
      assertMusicTrackStoragePathMatchesUpload(`${uid}/${tid}/../w.mp3`, uid, tid)
    ).toThrow();
    expect(() =>
      assertMusicTrackStoragePathMatchesUpload(`other/${tid}/song.mp3`, uid, tid)
    ).toThrow();
  });
});
