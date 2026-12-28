import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { liveMovementGamesEnabled } from "@/config/feature-flags";
import { adultBetaAccess, ageBandFromSettings } from "@/lib/arena/adult-beta-access";

const root = process.cwd();
const readSrc = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("adults-only beta access", () => {
  it("lets in only the 18_plus age band", () => {
    expect(adultBetaAccess("18_plus")).toEqual({ allowed: true });
    for (const band of ["under_13", "13_to_15", "16_to_17"] as const) {
      expect(adultBetaAccess(band)).toMatchObject({ allowed: false, reason: "under_18" });
    }
  });

  it("treats a missing age band as not an adult", () => {
    expect(adultBetaAccess(null)).toMatchObject({ allowed: false, reason: "age_unknown" });
    expect(ageBandFromSettings({})).toBeNull();
    expect(ageBandFromSettings({ age_band: "adult" })).toBeNull();
    expect(ageBandFromSettings(null)).toBeNull();
    expect(ageBandFromSettings({ age_band: "18_plus" })).toBe("18_plus");
  });

  it("needs both the live camera and its own switch", () => {
    expect(liveMovementGamesEnabled({ liveCamera: true, liveMovementGames: true })).toBe(true);
    expect(liveMovementGamesEnabled({ liveCamera: false, liveMovementGames: true })).toBe(false);
    expect(liveMovementGamesEnabled({ liveCamera: true, liveMovementGames: false })).toBe(false);
  });
});

describe("collapse runner server wiring", () => {
  const actions = readSrc("src/app/app/arena-pack-actions.ts");

  it("checks age on start and again on save", () => {
    const start = actions.slice(
      actions.indexOf("export async function startArenaPackAttemptAction"),
      actions.indexOf("export async function startArenaAttemptFromRulesAction")
    );
    expect(start).toContain('game.audience === "adults_beta"');
    expect(start).toContain("loadAdultBetaAccess");
    const persist = actions.slice(actions.indexOf("export async function persistCollapseRunnerAttemptAction"));
    expect(persist).toContain("loadAdultBetaAccess");
    expect(persist).toContain("adjudicateCollapseRun(row.id");
  });

  it("saves runs as practice, never as a ranked authority", () => {
    const persist = actions.slice(actions.indexOf("export async function persistCollapseRunnerAttemptAction"));
    expect(persist).toContain('score_authority: "practice"');
    expect(persist).not.toContain("server_local_device");
    expect(persist).not.toContain("attachPackMatchResult");
  });
});

describe("collapse runner play screen", () => {
  const panel = readSrc("src/components/arena/collapse-runner-play-panel.tsx");
  // The run uses the shared live camera hook, which owns the camera and its cleanup.
  const hook = readSrc("src/components/arena/use-live-movement-camera.ts");

  it("never records or uploads video", () => {
    for (const source of [panel, hook]) {
      expect(source).not.toMatch(/MediaRecorder|toDataURL|toBlob|fetch\(|sendBeacon/);
    }
    expect(panel).toContain("useLiveMovementCamera(");
    expect(panel).not.toContain("getUserMedia");
    expect(hook).toContain("audio: false");
  });

  it("turns the camera off when the screen closes or the page is left", () => {
    expect(hook).toContain("getTracks().forEach((track) => track.stop())");
    expect(hook).toContain('"visibilitychange"');
    expect(hook).toContain('"pagehide"');
    expect(hook).toContain("disposeVideoPoseLandmarker()");
  });

  it("re-renders only when the shown values change", () => {
    expect(panel).toContain("shownMovementRef");
    expect(panel).toContain("shownHudRef");
  });

  it("shows a camera-on note and a safe-space reminder", () => {
    expect(panel).toContain("Camera on");
    expect(panel).toMatch(/Clear a space/);
  });
});

describe("collapse runner with both flags on", () => {
  it("is live for adults only and builds its own meta", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_ENABLE_LIVE_CAMERA", "true");
    vi.stubEnv("NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES", "true");
    try {
      const pack = await import("@/lib/arena/game-pack");
      const attempt = await import("@/lib/arena/pack-attempt");
      const featured = await import("@/lib/arena/featured-games");
      expect(pack.getArenaGameDefinition("collapse-runner")?.availability).toBe("live");
      expect(pack.listAdultBetaArenaGames().map((g) => g.slug)).toEqual(["collapse-runner", "move-on-cue"]);
      expect(pack.listLiveArenaGamePack().some((g) => g.slug === "collapse-runner")).toBe(false);
      expect(featured.listLiveArenaGames().some((g) => g.slug === "collapse-runner")).toBe(false);
      expect(featured.listAdultBetaFeaturedGames().map((g) => g.slug)).toEqual([
        "collapse-runner",
        "move-on-cue",
      ]);
      const meta = attempt.buildArenaPackMeta({ gameSlug: "collapse-runner" })!;
      expect(meta).toMatchObject({
        path: "live_movement",
        objective: "escape",
        exerciseType: "collapse-runner",
        gameModeId: "apocalyptic-training",
        challengeId: null,
      });
      expect(meta.comparableKey).toContain("collapse-v1");
      expect(meta.comparableKey).toContain("camera_estimated");
      const display = await import("@/lib/arena/score-display");
      expect(display.arenaUsesHundredPointScoreDisplay("collapse-runner")).toBe(false);
      expect(attempt.formatArenaBoardScore("collapse-runner", 425)).toBe("425 pts");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
