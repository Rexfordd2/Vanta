import { describe, expect, it } from "vitest";
import {
  scrubProps,
  sanitizeAnalyticsEvents,
} from "@/lib/server/analytics-sanitize";

describe("playback privacy in analytics sanitize", () => {
  it("drops signed URL keys from props", () => {
    const scrubbed = scrubProps({
      signedUrl: "https://storage.example.com/rep-videos/clip.mp4?token=secret",
      playbackUrl: "https://storage.example.com/playback.mp4",
      videoUrl: "https://storage.example.com/video.mp4",
      reason: "forbidden",
    });

    expect(scrubbed.signedUrl).toBeUndefined();
    expect(scrubbed.playbackUrl).toBeUndefined();
    expect(scrubbed.videoUrl).toBeUndefined();
    expect(scrubbed.reason).toBe("forbidden");
  });

  it("redacts signed URL strings embedded in values", () => {
    const scrubbed = scrubProps({
      note: "see https://storage.example.com/rep-videos/clip.mp4?token=secret",
      reason: "expired",
    });

    expect(scrubbed.note).toBe("[redacted]");
    expect(scrubbed.reason).toBe("expired");
  });

  it("preserves playback_* diagnostic events with safe props only", () => {
    const events = sanitizeAnalyticsEvents([
      { name: "playback_request_denied", props: { reason: "forbidden" } },
      { name: "playback_request_succeeded", props: {} },
      { name: "playback_asset_missing", props: { reason: "missing_video" } },
      { name: "playback_url_refreshed", props: { refreshed: true } },
      { name: "playback_failed", props: { reason: "unknown" } },
    ]);

    expect(events).toEqual([
      { name: "playback_request_denied", props: { reason: "forbidden" } },
      { name: "playback_request_succeeded", props: {} },
      { name: "playback_asset_missing", props: { reason: "missing_video" } },
      { name: "playback_url_refreshed", props: { refreshed: true } },
      { name: "playback_failed", props: { reason: "unknown" } },
    ]);
  });

  it("strips URL-bearing props from playback event batches", () => {
    const [event] = sanitizeAnalyticsEvents([
      {
        name: "playback_request_succeeded",
        props: {
          signedUrl: "https://storage.example.com/clip.mp4?token=secret",
          reason: "ok",
        },
      },
    ]);

    expect(event?.props).toEqual({ reason: "ok" });
  });
});
