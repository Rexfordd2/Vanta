import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeMusicTrackInput } from "@/lib/music/music-track-validation";
import {
  buildSoundCloudEmbedUrl,
  importSoundCloudTrack,
  normalizeSoundCloudTrack,
  searchSoundCloudTracks,
} from "@/lib/soundcloud/soundcloud-client";
import * as soundcloudConfig from "@/lib/soundcloud/soundcloud-config";

describe("soundcloud-client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("normalizeSoundCloudTrack drops stream-oriented fields and maps metadata", () => {
    const n = normalizeSoundCloudTrack({
      id: 12345,
      title: " Test ",
      permalink_url: "https://soundcloud.com/creator/test",
      stream_url: "https://api.soundcloud.com/tracks/123/stream",
      user: { username: "creator" },
      artwork_url: "https://i1.sndcdn.com/artworks-large.jpg",
      duration: 180000,
    });
    expect(n).not.toBeNull();
    expect(n?.providerTrackId).toBe("12345");
    expect(n?.title).toBe("Test");
    expect(n?.permalinkUrl).toContain("soundcloud.com");
    expect(n?.artist).toBe("creator");
    expect(n?.durationMs).toBe(180000);
    expect(JSON.stringify(n)).not.toMatch(/stream/i);
  });

  it("buildSoundCloudEmbedUrl wraps permalink", () => {
    const embed = buildSoundCloudEmbedUrl("https://soundcloud.com/a/b");
    const u = new URL(embed);
    expect(u.searchParams.get("url")).toBe("https://soundcloud.com/a/b");
  });

  it("buildSoundCloudEmbedUrl rejects non-SoundCloud hosts", () => {
    expect(() => buildSoundCloudEmbedUrl("https://evil.com/x")).toThrow("soundcloud.com");
  });

  it("importSoundCloudTrack stores restricted private metadata without preview URL", () => {
    const row = importSoundCloudTrack({
      providerTrackId: "99",
      title: "Track",
      artist: "Artist",
      permalinkUrl: "https://soundcloud.com/artist/track",
      artworkUrl: "https://i1.sndcdn.com/artwork.jpg",
      durationMs: 60000,
      bpm: 120,
      playbackMode: "embed",
    });
    expect(row.provider).toBe("soundcloud");
    expect(row.rightsStatus).toBe("restricted");
    expect(row.visibility).toBe("private");
    expect(row.playbackType).toBe("embed");
    expect(row.previewUrl).toBeNull();
    expect(row.externalUrl).toBe("https://soundcloud.com/artist/track");
    expect(row.embedUrl).toContain("w.soundcloud.com");
    expect(row.providerTrackId).toBe("99");
  });

  it("importSoundCloudTrack external mode skips embed URL", () => {
    const row = importSoundCloudTrack({
      providerTrackId: "1",
      title: "Track",
      artist: null,
      permalinkUrl: "https://soundcloud.com/artist/track",
      artworkUrl: null,
      durationMs: null,
      bpm: null,
      playbackMode: "external",
    });
    expect(row.playbackType).toBe("external");
    expect(row.embedUrl).toBeNull();
  });

  it("normalized soundcloud row never stores preview from API noise", () => {
    const normalized = normalizeMusicTrackInput({
      provider: "soundcloud",
      title: "t",
      providerTrackId: "1",
      externalUrl: "https://soundcloud.com/x/y",
      previewUrl: "https://api.soundcloud.com/tracks/1/stream",
      playbackType: "external",
    });
    expect(normalized.previewUrl).toBeNull();
  });

  it("searchSoundCloudTracks returns not_configured without credentials", async () => {
    vi.spyOn(soundcloudConfig, "getSoundCloudServerConfigOrNull").mockReturnValue(null);
    const out = await searchSoundCloudTracks("beat");
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.code).toBe("not_configured");
    }
  });
});
