/**
 * Live Beat v2 page gates. Just Lift Live Beat is not found unless the game
 * mode, live camera, live movement games and Live Beat switches are all on and
 * demo mode is off; under-18 or a missing age band sees the blocked message;
 * an age check error is not found. Beat Drop keeps the first squat screen
 * until the Live Beat switch is on.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const access = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/app/app/arena-pack-actions", () => ({
  getArenaAdultBetaAccessAction: () => access.fn(),
}));
vi.mock("@/components/nav/athlete-nav", () => ({ AthleteHeader: () => null }));
vi.mock("@/components/arena/live-beat-arena-panel", () => ({
  LiveBeatArenaPanel: (props: { game: string; defaultMovement?: string; defaultBpm?: number }) =>
    `v2:${props.game}:${props.defaultMovement ?? ""}:${props.defaultBpm ?? ""}`,
}));
vi.mock("@/components/arena/live-beat-practice-panel", () => ({ LiveBeatPracticePanel: () => "v1" }));

const ON = {
  NEXT_PUBLIC_ENABLE_GAME_MODE: "true",
  NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "true",
  NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES: "true",
  NEXT_PUBLIC_ENABLE_LIVE_BEAT: "true",
  NEXT_PUBLIC_DEMO_MODE: "false",
};

async function justLift(env: Record<string, string>, exercise?: string) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/arena/games/just-lift/live/page");
  const tree = (await mod.default({ searchParams: Promise.resolve({ exercise }) })) as ReactElement;
  return renderToStaticMarkup(tree as ReactNode as ReactElement);
}

async function beatDrop(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/arena/games/[gameSlug]/live/page");
  const tree = (await mod.default({ params: Promise.resolve({ gameSlug: "beat-drop" }) })) as ReactElement;
  return renderToStaticMarkup(tree);
}

afterEach(() => {
  vi.unstubAllEnvs();
  access.fn.mockReset();
});

describe("Just Lift Live Beat page", () => {
  it.each([
    "NEXT_PUBLIC_ENABLE_LIVE_BEAT",
    "NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES",
    "NEXT_PUBLIC_ENABLE_LIVE_CAMERA",
  ])("is not found with %s off, and never reads the age band", async (key) => {
    await expect(justLift({ ...ON, [key]: "false" })).rejects.toThrow("NOT_FOUND");
    expect(access.fn).not.toHaveBeenCalled();
  });

  it("is not found in demo mode", async () => {
    await expect(justLift({ ...ON, NEXT_PUBLIC_DEMO_MODE: "true" })).rejects.toThrow("NOT_FOUND");
  });

  it("goes home with game mode off", async () => {
    await expect(justLift({ ...ON, NEXT_PUBLIC_ENABLE_GAME_MODE: "false" })).rejects.toThrow("REDIRECT:/app");
  });

  it("shows the blocked message for under 18 and never the camera screen", async () => {
    access.fn.mockResolvedValue({ allowed: false, reason: "under_18", message: "Live camera games are for 18 and over." });
    const html = await justLift(ON);
    expect(html).toContain("Live camera games are for 18 and over.");
    expect(html).not.toContain("v2:");
  });

  it("is not found when the age check fails", async () => {
    access.fn.mockRejectedValue(new Error("Not authenticated"));
    await expect(justLift(ON)).rejects.toThrow("NOT_FOUND");
  });

  it("opens on the picked exercise at its own target tempo, and falls back to squats", async () => {
    access.fn.mockResolvedValue({ allowed: true });
    expect(await justLift(ON, "jump")).toContain("v2:just-lift:jump:72");
    expect(await justLift(ON, "squat")).toContain("v2:just-lift:squat:60");
    expect(await justLift(ON, "push_up")).toContain("v2:just-lift:squat:60");
  });
});

describe("Beat Drop Live Beat page", () => {
  it("keeps the first squat screen until the Live Beat switch is on", async () => {
    access.fn.mockResolvedValue({ allowed: true });
    expect(await beatDrop({ ...ON, NEXT_PUBLIC_ENABLE_LIVE_BEAT: "false" })).toContain(">v1<");
    expect(await beatDrop(ON)).toContain(">v2:beat-drop::<");
  });

  it("still blocks under 18 with the switch on", async () => {
    access.fn.mockResolvedValue({ allowed: false, reason: "under_18", message: "Adults only." });
    const html = await beatDrop(ON);
    expect(html).toContain("Adults only.");
    expect(html).not.toContain("v2:");
  });
});
