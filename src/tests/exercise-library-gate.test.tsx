/**
 * Exercise library and workout builder pages: behind the Movement Lab
 * switch, adults only and never in demo mode, like the lab.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const adult = vi.hoisted(() => ({ fn: vi.fn() }));
const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  })
);

vi.mock("next/navigation", async (importActual) => ({ ...(await importActual<object>()), notFound }));
vi.mock("@/app/app/arena-pack-actions", () => ({ getArenaAdultBetaAccessAction: () => adult.fn() }));
vi.mock("@/components/exercise-library/exercise-library-screen", () => ({ ExerciseLibraryScreen: () => null }));
vi.mock("@/components/exercise-library/workout-builder-screen", () => ({ WorkoutBuilderScreen: () => null }));
vi.mock("@/components/nav/athlete-nav", () => ({ AthleteHeader: () => null }));

afterEach(() => {
  vi.unstubAllEnvs();
  adult.fn.mockReset();
  notFound.mockClear();
});

const PAGES = {
  library: () => import("@/app/app/grade/movement-lab/library/page"),
  builder: () => import("@/app/app/grade/movement-lab/builder/page"),
} as const;

async function openPage(which: keyof typeof PAGES, env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await PAGES[which]();
  return mod.default();
}

describe.each(["library", "builder"] as const)("%s page", (which) => {
  it("is not found with the switch off, even for an adult", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    await expect(openPage(which, { NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "" })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(adult.fn).not.toHaveBeenCalled();
  });

  it("is not found for anyone not on the adults-only list, on any error, or in demo mode", async () => {
    adult.fn.mockResolvedValue({ allowed: false });
    await expect(openPage(which, { NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).rejects.toThrow("NEXT_NOT_FOUND");
    adult.fn.mockRejectedValue(new Error("offline"));
    await expect(openPage(which, { NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).rejects.toThrow("NEXT_NOT_FOUND");
    adult.fn.mockResolvedValue({ allowed: true });
    await expect(openPage(which, { NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "true" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("opens for an adult with the switch on", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    expect(await openPage(which, { NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).toBeTruthy();
    expect(notFound).not.toHaveBeenCalled();
  });
});
