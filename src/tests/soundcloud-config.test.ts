import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getSoundCloudReadiness,
  getSoundCloudServerConfigOrNull,
} from "@/lib/soundcloud/soundcloud-config";

describe("soundcloud-config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports not configured when env vars are missing", () => {
    vi.stubEnv("SOUNDCLOUD_CLIENT_ID", "");
    vi.stubEnv("SOUNDCLOUD_CLIENT_SECRET", "");
    const r = getSoundCloudReadiness();
    expect(r.configured).toBe(false);
    expect(r.missing).toContain("SOUNDCLOUD_CLIENT_ID");
    expect(r.missing).toContain("SOUNDCLOUD_CLIENT_SECRET");
    expect(getSoundCloudServerConfigOrNull()).toBeNull();
  });

  it("returns config when id and secret are set (values not exposed)", () => {
    vi.stubEnv("SOUNDCLOUD_CLIENT_ID", "id-test");
    vi.stubEnv("SOUNDCLOUD_CLIENT_SECRET", "secret-test");
    vi.stubEnv("SOUNDCLOUD_REDIRECT_URI", "https://example.com/cb");
    const r = getSoundCloudReadiness();
    expect(r.configured).toBe(true);
    expect(r.missing).toEqual([]);
    const cfg = getSoundCloudServerConfigOrNull();
    expect(cfg).not.toBeNull();
    expect(cfg?.clientId).toBe("id-test");
    expect(cfg?.clientSecret).toBe("secret-test");
    expect(cfg?.redirectUri).toBe("https://example.com/cb");
    expect(cfg?.apiBaseUrl).toBe("https://api.soundcloud.com");
    expect(cfg?.authBaseUrl).toBe("https://secure.soundcloud.com");
  });

  it("respects optional API base override", () => {
    vi.stubEnv("SOUNDCLOUD_CLIENT_ID", "x");
    vi.stubEnv("SOUNDCLOUD_CLIENT_SECRET", "y");
    vi.stubEnv("SOUNDCLOUD_API_BASE_URL", "https://api.example.com/v2");
    const cfg = getSoundCloudServerConfigOrNull();
    expect(cfg?.apiBaseUrl).toBe("https://api.example.com/v2");
  });
});
