import { describe, expect, it, beforeEach, vi, afterEach } from "vitest";
import {
  checkAnalyticsIngestRateLimit,
  getIngestClientIp,
  resetAnalyticsIngestRateLimitState,
} from "@/lib/server/analytics-ingest-rate-limit";

describe("analytics-ingest-rate-limit", () => {
  beforeEach(() => {
    resetAnalyticsIngestRateLimitState();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("getIngestClientIp prefers first x-forwarded-for hop", () => {
    const req = new Request("http://localhost/api/events", {
      headers: { "x-forwarded-for": "203.0.113.1, 10.0.0.1" },
    });
    expect(getIngestClientIp(req)).toBe("203.0.113.1");
  });

  it("getIngestClientIp falls back to x-real-ip then unknown", () => {
    expect(
      getIngestClientIp(
        new Request("http://localhost/", {
          headers: { "x-real-ip": "198.51.100.2" },
        })
      )
    ).toBe("198.51.100.2");
    expect(getIngestClientIp(new Request("http://localhost/"))).toBe("unknown");
  });

  it("allows up to MAX_REQUESTS_PER_WINDOW then 429 until window rolls", () => {
    const ip = "192.0.2.1";
    for (let i = 0; i < 120; i++) {
      expect(checkAnalyticsIngestRateLimit(ip)).toEqual({ allowed: true });
    }
    const blocked = checkAnalyticsIngestRateLimit(ip);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
    }

    vi.advanceTimersByTime(60_001);
    expect(checkAnalyticsIngestRateLimit(ip)).toEqual({ allowed: true });
  });

  it("tracks IPs independently", () => {
    expect(checkAnalyticsIngestRateLimit("192.0.2.10")).toEqual({ allowed: true });
    expect(checkAnalyticsIngestRateLimit("192.0.2.11")).toEqual({ allowed: true });
  });
});
