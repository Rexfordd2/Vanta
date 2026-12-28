/**
 * Live coach engine gate on the Grade page: it rides on the live form coach's
 * adults-only gate, and both engine switches are off unless set.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { liveCoachEngineEnabled } from "@/config/feature-flags";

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

type Props = { liveFormCoach: boolean; liveCoach: { enabled: boolean; experimentalAllowed: boolean } };

async function renderedProps(env: Record<string, string>): Promise<Props> {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/grade/page");
  const tree = (await mod.default()) as ReactElement<{ children: ReactElement }>;
  const boundary = tree.props.children as ReactElement<{ children: ReactElement<Props> }>;
  return boundary.props.children.props;
}

const ON = {
  NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "true",
  NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH: "true",
  NEXT_PUBLIC_ENABLE_LIVE_COACH_ENGINE: "true",
  NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL: "true",
  NEXT_PUBLIC_DEMO_MODE: "false",
};

afterEach(() => {
  vi.unstubAllEnvs();
  access.fn.mockReset();
});

describe("live coach engine switch", () => {
  it("needs the live camera, the form coach and its own switch", () => {
    expect(liveCoachEngineEnabled({ liveCamera: true, liveFormCoach: true, liveCoachEngine: true })).toBe(true);
    expect(liveCoachEngineEnabled({ liveCamera: true, liveFormCoach: true, liveCoachEngine: false })).toBe(false);
    expect(liveCoachEngineEnabled({ liveCamera: true, liveFormCoach: false, liveCoachEngine: true })).toBe(false);
    expect(liveCoachEngineEnabled({ liveCamera: false, liveFormCoach: true, liveCoachEngine: true })).toBe(false);
  });
});

describe("Grade page live coach engine gate", () => {
  it("is off by default even for an adult", async () => {
    access.fn.mockResolvedValue({ allowed: true });
    const props = await renderedProps({
      NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "true",
      NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH: "true",
      NEXT_PUBLIC_ENABLE_LIVE_COACH_ENGINE: "",
      NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL: "",
      NEXT_PUBLIC_DEMO_MODE: "false",
    });
    expect(props.liveFormCoach).toBe(true);
    expect(props.liveCoach).toEqual({ enabled: false, experimentalAllowed: false });
  });

  it("is off for under 18 or a missing age band, with every switch on", async () => {
    access.fn.mockResolvedValue({ allowed: false, reason: "under_18", message: "" });
    expect((await renderedProps(ON)).liveCoach).toEqual({ enabled: false, experimentalAllowed: false });
    access.fn.mockResolvedValue({ allowed: false, reason: "age_unknown", message: "" });
    expect((await renderedProps(ON)).liveCoach).toEqual({ enabled: false, experimentalAllowed: false });
  });

  it("is off when the age check fails or in demo mode", async () => {
    access.fn.mockRejectedValue(new Error("Not authenticated"));
    expect((await renderedProps(ON)).liveCoach.enabled).toBe(false);
    access.fn.mockResolvedValue({ allowed: true });
    expect((await renderedProps({ ...ON, NEXT_PUBLIC_DEMO_MODE: "true" })).liveCoach.enabled).toBe(false);
  });

  it("is on for an adult only with the engine switch; experimental feedback needs its own switch", async () => {
    access.fn.mockResolvedValue({ allowed: true });
    expect((await renderedProps(ON)).liveCoach).toEqual({ enabled: true, experimentalAllowed: true });
    expect(
      (await renderedProps({ ...ON, NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL: "false" })).liveCoach
    ).toEqual({ enabled: true, experimentalAllowed: false });
  });
});
