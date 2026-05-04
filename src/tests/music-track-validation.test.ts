import { describe, expect, it } from "vitest";
import {
  assertRawMetadataSafe,
  normalizeManualMusicTrackForm,
  normalizeMusicTrackInput,
  BPM_MIN,
  BPM_MAX,
} from "@/lib/music/music-track-validation";

describe("music-track-validation", () => {
  it("requires title", () => {
    expect(() =>
      normalizeMusicTrackInput({
        provider: "manual",
        title: "   ",
        rightsStatus: "user_provided",
      })
    ).toThrow("Title is required.");
  });

  it("rejects invalid provider", () => {
    expect(() =>
      normalizeMusicTrackInput({
        provider: "invalid" as never,
        title: "x",
        rightsStatus: "user_provided",
      })
    ).toThrow("Invalid provider.");
  });

  it("clamps BPM to 20–240", () => {
    const high = normalizeMusicTrackInput({
      provider: "manual",
      title: "t",
      bpm: 400,
      rightsStatus: "user_provided",
    });
    expect(high.bpm).toBe(BPM_MAX);
    const low = normalizeMusicTrackInput({
      provider: "manual",
      title: "t",
      bpm: 5,
      rightsStatus: "user_provided",
    });
    expect(low.bpm).toBe(BPM_MIN);
  });

  it("forbids storage_path unless uploaded_mp3", () => {
    expect(() =>
      normalizeMusicTrackInput({
        provider: "manual",
        title: "t",
        storagePath: "bucket/key",
        rightsStatus: "user_provided",
      })
    ).toThrow("storage_path is only allowed");
  });

  it("allows storage_path for uploaded_mp3", () => {
    const n = normalizeMusicTrackInput({
      provider: "uploaded_mp3",
      title: "t",
      storagePath: "aa/bb/cc.mp3",
      rightsStatus: "licensed",
    });
    expect(n.storagePath).toBe("aa/bb/cc.mp3");
    expect(n.rightsStatus).toBe("user_provided");
    expect(n.playbackType).toBe("upload");
  });

  it("forces upload playback type for uploaded_mp3", () => {
    const n = normalizeMusicTrackInput({
      provider: "uploaded_mp3",
      title: "t",
      playbackType: "none",
      rightsStatus: "user_provided",
    });
    expect(n.playbackType).toBe("upload");
  });

  it("rejects unsafe storage_path for uploaded_mp3", () => {
    expect(() =>
      normalizeMusicTrackInput({
        provider: "uploaded_mp3",
        title: "t",
        storagePath: "../evil.mp3",
        rightsStatus: "user_provided",
      })
    ).toThrow("Invalid storage path");
  });

  it("defaults manual visibility to private via normalizer", () => {
    const n = normalizeManualMusicTrackForm({
      title: "Warmup",
      bpm: 80,
    });
    expect(n.visibility).toBe("private");
    expect(n.rightsStatus).toBe("user_provided");
  });

  it("defaults soundcloud rights to restricted and strips preview URL", () => {
    const n = normalizeMusicTrackInput({
      provider: "soundcloud",
      title: "t",
      providerTrackId: "123",
      externalUrl: "https://soundcloud.com/artist/track",
      previewUrl: "https://api.soundcloud.com/tracks/123/stream",
      playbackType: "external",
    });
    expect(n.rightsStatus).toBe("restricted");
    expect(n.previewUrl).toBeNull();
  });

  it("defaults spotify rights to restricted and strips preview URL", () => {
    const n = normalizeMusicTrackInput({
      provider: "spotify",
      title: "t",
      providerTrackId: "4uLU6hMCjMI75M1A2tKUQC",
      externalUrl: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
      previewUrl: "https://p.scdn.co/mp3-preview/fake",
      playbackType: "external",
    });
    expect(n.rightsStatus).toBe("restricted");
    expect(n.previewUrl).toBeNull();
    expect(n.playbackType).toBe("external");
  });

  it("coerces spotify playback to embed when invalid", () => {
    const n = normalizeMusicTrackInput({
      provider: "spotify",
      title: "t",
      providerTrackId: "abc",
      externalUrl: "https://open.spotify.com/track/abc",
      playbackType: "none",
    });
    expect(n.playbackType).toBe("embed");
  });

  it("raw_metadata rejects secret-like strings", () => {
    expect(() =>
      assertRawMetadataSafe({ k: "api_key: sk_live_abc123" })
    ).toThrow("secret tokens");
  });

  it("raw_metadata rejects private media URLs", () => {
    expect(() =>
      assertRawMetadataSafe({ u: "https://bucket.s3.amazonaws.com/x" })
    ).toThrow("private media URLs");
  });

  it("raw_metadata rejects video file URLs", () => {
    expect(() =>
      assertRawMetadataSafe({ v: "https://example.com/clip.mp4" })
    ).toThrow("video/media file URLs");
  });
});
