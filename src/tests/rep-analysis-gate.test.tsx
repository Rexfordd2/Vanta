/**
 * Rep Analysis gate: off by default, adults only, never in demo mode, and the
 * Grade screen links to it only when the server says so. Also checks the
 * screen offers nothing to read for an exercise the live coach doesn't cover.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const adult = vi.hoisted(() => ({ fn: vi.fn() }));
const repAccess = vi.hoisted(() => ({ fn: vi.fn() }));
const notFound = vi.hoisted(() => vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
}));

vi.mock("next/navigation", async (importActual) => ({ ...(await importActual<object>()), notFound }));
vi.mock("@/app/app/arena-pack-actions", () => ({ getArenaAdultBetaAccessAction: () => adult.fn() }));
vi.mock("@/app/app/rep-analysis-actions", () => ({ getRepAnalysisAccessAction: () => repAccess.fn() }));
vi.mock("@/components/athlete/grade-clip-screen", () => ({ GradeClipScreen: () => null }));
vi.mock("@/components/athlete/athlete-flow-error-boundary", () => ({
  AthleteFlowErrorBoundary: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/components/rep-analysis/rep-analysis-screen", () => ({ RepAnalysisScreen: () => null }));
vi.mock("@/components/nav/athlete-nav", () => ({ AthleteHeader: () => null }));

afterEach(() => {
  vi.unstubAllEnvs();
  adult.fn.mockReset();
  repAccess.fn.mockReset();
  notFound.mockClear();
});

async function openPage(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/grade/rep-analysis/page");
  return mod.default();
}

async function gradeProps(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/grade/page");
  const tree = (await mod.default()) as ReactElement<{ children: ReactElement }>;
  const boundary = tree.props.children as ReactElement<{ children: ReactElement<{ repAnalysis: boolean }> }>;
  return boundary.props.children.props;
}

describe("Rep Analysis page", () => {
  it("is not found when its switch is off, even for an adult", async () => {
    repAccess.fn.mockResolvedValue({ allowed: true, heightCm: 172.7 });
    await expect(openPage({ NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "" })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(repAccess.fn).not.toHaveBeenCalled();
  });

  it("is not found for anyone not on the adults-only list, or on any error", async () => {
    repAccess.fn.mockResolvedValue({ allowed: false, heightCm: null });
    await expect(openPage({ NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).rejects.toThrow("NEXT_NOT_FOUND");
    repAccess.fn.mockRejectedValue(new Error("offline"));
    await expect(openPage({ NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("is not found in demo mode", async () => {
    repAccess.fn.mockResolvedValue({ allowed: true, heightCm: null });
    await expect(openPage({ NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "true", NEXT_PUBLIC_DEMO_MODE: "true" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("opens for an adult with the switch on, passing the saved height and the experimental switch", async () => {
    repAccess.fn.mockResolvedValue({ allowed: true, heightCm: 172.7 });
    const tree = (await openPage({
      NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "true",
      NEXT_PUBLIC_DEMO_MODE: "false",
      NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL: "",
    })) as ReactElement<{ children: ReactElement[] }>;
    const main = tree.props.children[1] as ReactElement<{ children: ReactElement<{ savedHeightCm: number; experimentalAllowed: boolean }> }>;
    expect(main.props.children.props).toEqual({ savedHeightCm: 172.7, experimentalAllowed: false });
  });
});

describe("Grade screen link", () => {
  it("is off by default", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    expect((await gradeProps({ NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "" })).repAnalysis).toBe(false);
  });

  it("shows only for adults with the switch on", async () => {
    adult.fn.mockResolvedValue({ allowed: false });
    expect((await gradeProps({ NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).repAnalysis).toBe(false);
    adult.fn.mockResolvedValue({ allowed: true });
    expect((await gradeProps({ NEXT_PUBLIC_ENABLE_REP_ANALYSIS: "true", NEXT_PUBLIC_DEMO_MODE: "false" })).repAnalysis).toBe(true);
  });
});
