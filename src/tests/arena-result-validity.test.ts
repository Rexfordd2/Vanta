import { describe, expect, it } from "vitest";
import {
  isLeaderboardEligible,
  resolveArenaMeasurementClass,
} from "@/lib/arena/measurement-class";
import {
  buildArenaComparableKey,
  buildValidArenaResult,
} from "@/lib/arena/result-validity";

describe("arena measurement class", () => {
  it("maps phone pose/velocity/heuristic to camera_estimated, never verified", () => {
    expect(resolveArenaMeasurementClass({ source: "pose" })).toBe("camera_estimated");
    expect(resolveArenaMeasurementClass({ source: "velocity" })).toBe("camera_estimated");
    expect(resolveArenaMeasurementClass({ source: "heuristic" })).toBe("camera_estimated");
    expect(
      resolveArenaMeasurementClass({ source: "pose", cameraVerified: true })
    ).toBe("camera_verified");
  });

  it("does not treat demo or missing data as a scored class", () => {
    expect(resolveArenaMeasurementClass({ source: "demo" })).toBe("unavailable");
    expect(resolveArenaMeasurementClass({ source: "unavailable" })).toBe("unavailable");
    expect(resolveArenaMeasurementClass({ source: "manual" })).toBe("manual");
    expect(resolveArenaMeasurementClass({ source: "local_device" })).toBe("local_device");
    expect(
      resolveArenaMeasurementClass({ source: "pose", connectedHardware: true })
    ).toBe("connected_hardware");
  });

  it("never ranks manual or unavailable against camera/hardware", () => {
    expect(
      isLeaderboardEligible({ score: 90, measurementClass: "manual" })
    ).toBe(false);
    expect(
      isLeaderboardEligible({ score: null, measurementClass: "camera_estimated" })
    ).toBe(false);
    expect(
      isLeaderboardEligible({ score: 90, measurementClass: "camera_estimated" })
    ).toBe(true);
    expect(
      isLeaderboardEligible({ score: 247, measurementClass: "local_device" })
    ).toBe(true);
  });
});

describe("arena result validity", () => {
  it("does not invent a score when measurement is missing", () => {
    const result = buildValidArenaResult({
      gameSlug: "just-lift",
      score: null,
      measurementClass: "camera_estimated",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.score).toBeNull();
    expect(result.measurementClass).toBe("unavailable");
    expect(result.leaderboardEligible).toBe(false);
  });

  it("clears a score when class is unavailable", () => {
    const result = buildValidArenaResult({
      gameSlug: "just-lift",
      score: 88,
      measurementClass: "unavailable",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.score).toBeNull();
    expect(result.measurementClass).toBe("unavailable");
  });

  it("keeps a real camera-estimated score and comparable key", () => {
    const result = buildValidArenaResult({
      gameSlug: "just-lift",
      score: 82,
      measurementClass: "camera_estimated",
      comparableKeyParts: { movement: "squat", bpm: 60 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.score).toBe(82);
    expect(result.leaderboardEligible).toBe(true);
    expect(result.comparableKey).toContain("just-lift");
    expect(result.comparableKey).toContain("camera_estimated");
    expect(result.comparableKey).toContain("bpm=60");
  });

  it("rejects a blank game slug instead of fabricating identity", () => {
    const result = buildValidArenaResult({
      gameSlug: "  ",
      score: 10,
      measurementClass: "camera_estimated",
    });
    expect(result).toEqual({ ok: false, reason: "game_required" });
  });

  it("does not compare different measurement classes under one key", () => {
    const camera = buildArenaComparableKey({
      gameSlug: "just-lift",
      rulesVersion: "arena-rules-v1",
      scoringVersion: "arena-scoring-v1",
      measurementClass: "camera_estimated",
    });
    const manual = buildArenaComparableKey({
      gameSlug: "just-lift",
      rulesVersion: "arena-rules-v1",
      scoringVersion: "arena-scoring-v1",
      measurementClass: "manual",
    });
    expect(camera).not.toBe(manual);
  });
});
