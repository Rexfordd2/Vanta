/**
 * Movement Lab gate: off by default, adults only, never in demo mode, and the
 * Grade screen links to it only when the server says so.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const adult = vi.hoisted(() => ({ fn: vi.fn() }));
const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  })
);

vi.mock("next/navigation", async (importActual) => ({ ...(await importActual<object>()), notFound }));
vi.mock("@/app/app/arena-pack-actions", () => ({ getArenaAdultBetaAccessAction: () => adult.fn() }));
vi.mock("@/components/athlete/grade-clip-screen", () => ({ GradeClipScreen: () => null }));
vi.mock("@/components/athlete/athlete-flow-error-boundary", () => ({
  AthleteFlowErrorBoundary: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/components/movement-lab/movement-lab-screen", () => ({ MovementLabScreen: () => null }));
vi.mock("@/components/nav/athlete-nav", () => ({ AthleteHeader: () => null }));

afterEach(() => {
  vi.unstubAllEnvs();
  adult.fn.mockReset();
  notFound.mockClear();
});

async function openPage(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/grade/movement-lab/page");
  return mod.default({ searchParams: Promise.resolve({}) });
}

async function gradeProps(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/grade/page");
  const tree = (await mod.default()) as ReactElement<{ children: ReactElement }>;
  const boundary = tree.props.children as ReactElement<{ children: ReactElement<{ movementLab: boolean }> }>;
  return boundary.props.children.props;
}

describe("Movement Lab page", () => {
  it("is not found when its switch is off, even for an adult", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    await expect(openPage({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "" })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(adult.fn).not.toHaveBeenCalled();
  });

  it("is not found for anyone not on the adults-only list, or on any error", async () => {
    adult.fn.mockResolvedValue({ allowed: false });
    await expect(openPage({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).rejects.toThrow("NEXT_NOT_FOUND");
    adult.fn.mockRejectedValue(new Error("offline"));
    await expect(openPage({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("is not found in demo mode", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    await expect(openPage({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "true" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("opens for an adult with the switch on", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    const tree = await openPage({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" });
    expect(tree).toBeTruthy();
    expect(notFound).not.toHaveBeenCalled();
  });
});

describe("Grade screen link", () => {
  it("is shown only for an adult with the switch on", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    expect((await gradeProps({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).movementLab).toBe(true);
    expect((await gradeProps({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "", NEXT_PUBLIC_DEMO_MODE: "false" })).movementLab).toBe(false);
    adult.fn.mockResolvedValue({ allowed: false });
    expect((await gradeProps({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).movementLab).toBe(false);
    adult.fn.mockRejectedValue(new Error("offline"));
    expect((await gradeProps({ NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).movementLab).toBe(false);
  });
});
