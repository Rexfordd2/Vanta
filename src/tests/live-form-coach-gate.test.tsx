/**
 * Live form coach gate on the Grade page: switch off, demo mode, an error or
 * any age band other than 18_plus all leave the coach off.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const access = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock("@/app/app/arena-pack-actions", () => ({
  getArenaAdultBetaAccessAction: () => access.fn(),
}));
vi.mock("@/components/athlete/grade-clip-screen", () => ({
  GradeClipScreen: () => null,
}));
vi.mock("@/components/athlete/athlete-flow-error-boundary", () => ({
  AthleteFlowErrorBoundary: ({ children }: { children: unknown }) => children,
}));

async function renderedCoachProp(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/grade/page");
  const tree = (await mod.default()) as ReactElement<{ children: ReactElement }>;
  // <Suspense><AthleteFlowErrorBoundary><GradeClipScreen liveFormCoach /></…></Suspense>
  const boundary = tree.props.children as ReactElement<{ children: ReactElement<{ liveFormCoach: boolean }> }>;
  return boundary.props.children.props.liveFormCoach;
}

const ON = {
  NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "true",
  NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH: "true",
  NEXT_PUBLIC_DEMO_MODE: "false",
};

afterEach(() => {
  vi.unstubAllEnvs();
  access.fn.mockReset();
});

describe("Grade page live form coach gate", () => {
  it("is off and never reads the age band when the switch is off", async () => {
    expect(await renderedCoachProp({ ...ON, NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH: "false" })).toBe(false);
    expect(access.fn).not.toHaveBeenCalled();
  });

  it("is off without the live camera", async () => {
    expect(await renderedCoachProp({ ...ON, NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "false" })).toBe(false);
    expect(access.fn).not.toHaveBeenCalled();
  });

  it("is off in demo mode", async () => {
    expect(await renderedCoachProp({ ...ON, NEXT_PUBLIC_DEMO_MODE: "true" })).toBe(false);
  });

  it("is off for under 18 or a missing age band", async () => {
    access.fn.mockResolvedValue({ allowed: false, reason: "under_18", message: "" });
    expect(await renderedCoachProp(ON)).toBe(false);
    access.fn.mockResolvedValue({ allowed: false, reason: "age_unknown", message: "" });
    expect(await renderedCoachProp(ON)).toBe(false);
  });

  it("is off when the age check fails", async () => {
    access.fn.mockRejectedValue(new Error("Not authenticated"));
    expect(await renderedCoachProp(ON)).toBe(false);
  });

  it("is on only for an 18 and over athlete with both switches on", async () => {
    access.fn.mockResolvedValue({ allowed: true });
    expect(await renderedCoachProp(ON)).toBe(true);
  });
});
