// @vitest-environment jsdom

/**
 * Movement Lab age-group step: with the switch on and no age group on file,
 * the lab, library and builder ask for it instead of a 404, and the Grade
 * screen still links to the lab. Under 18 stays closed. Saving the age group
 * keeps the other settings, never changes one already on file, and opens the
 * page only at 18 or older.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

const adult = vi.hoisted(() => ({ fn: vi.fn() }));
const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  })
);
const refresh = vi.hoisted(() => vi.fn());
const save = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock("next/navigation", async (importActual) => ({
  ...(await importActual<object>()),
  notFound,
  useRouter: () => ({ refresh }),
}));
vi.mock("@/app/app/arena-pack-actions", () => ({ getArenaAdultBetaAccessAction: () => adult.fn() }));
vi.mock("@/app/app/age-group-actions", () => ({ saveAgeGroupAction: (fd: FormData) => save.fn(fd) }));
vi.mock("@/components/athlete/grade-clip-screen", () => ({ GradeClipScreen: () => null }));
vi.mock("@/components/athlete/athlete-flow-error-boundary", () => ({
  AthleteFlowErrorBoundary: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/components/movement-lab/movement-lab-screen", () => ({ MovementLabScreen: () => null }));
vi.mock("@/components/exercise-library/exercise-library-screen", () => ({ ExerciseLibraryScreen: () => null }));
vi.mock("@/components/exercise-library/workout-builder-screen", () => ({ WorkoutBuilderScreen: () => null }));
vi.mock("@/components/nav/athlete-nav", () => ({ AthleteHeader: () => null }));

import { AdultAgeGroupStep } from "@/components/arena/adult-age-group-step";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  adult.fn.mockReset();
  save.fn.mockReset();
  refresh.mockClear();
  notFound.mockClear();
});

const ON = { NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "true", NEXT_PUBLIC_DEMO_MODE: "false" };
const AGE_UNKNOWN = { allowed: false, reason: "age_unknown", message: "x" };
const UNDER_18 = { allowed: false, reason: "under_18", message: "x" };

const PAGES = {
  lab: async () => (await import("@/app/app/grade/movement-lab/page")).default({ searchParams: Promise.resolve({}) }),
  library: async () => (await import("@/app/app/grade/movement-lab/library/page")).default(),
  builder: async () => (await import("@/app/app/grade/movement-lab/builder/page")).default(),
} as const;

async function openPage(which: keyof typeof PAGES, env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return PAGES[which]();
}

function hasStep(node: ReactNode): boolean {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some(hasStep);
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (typeof el.type === "function" && el.type.name === "AdultAgeGroupStep") return true;
  return hasStep(el.props?.children);
}

describe.each(["lab", "library", "builder"] as const)("%s page with no age group on file", (which) => {
  it("asks for the age group instead of a 404", async () => {
    adult.fn.mockResolvedValue(AGE_UNKNOWN);
    const tree = await openPage(which, ON);
    expect(notFound).not.toHaveBeenCalled();
    expect(hasStep(tree)).toBe(true);
  });

  it("stays closed under 18, with the switch off, and in demo mode", async () => {
    adult.fn.mockResolvedValue(UNDER_18);
    await expect(openPage(which, ON)).rejects.toThrow("NEXT_NOT_FOUND");
    adult.fn.mockResolvedValue(AGE_UNKNOWN);
    await expect(openPage(which, { ...ON, NEXT_PUBLIC_ENABLE_MOVEMENT_LAB: "" })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(openPage(which, { ...ON, NEXT_PUBLIC_DEMO_MODE: "true" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("opens the page itself for an adult", async () => {
    adult.fn.mockResolvedValue({ allowed: true });
    const tree = await openPage(which, ON);
    expect(hasStep(tree)).toBe(false);
  });
});

describe("Grade screen link with no age group on file", () => {
  async function linkShown(env: Record<string, string>) {
    vi.resetModules();
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const mod = await import("@/app/app/grade/page");
    const tree = (await mod.default()) as ReactElement<{ children: ReactElement }>;
    const boundary = tree.props.children as ReactElement<{ children: ReactElement<{ movementLab: boolean }> }>;
    return boundary.props.children.props.movementLab;
  }

  it("links to the lab so it can ask, but not under 18", async () => {
    adult.fn.mockResolvedValue(AGE_UNKNOWN);
    expect(await linkShown(ON)).toBe(true);
    adult.fn.mockResolvedValue(UNDER_18);
    expect(await linkShown(ON)).toBe(false);
  });
});

describe("Age group step", () => {
  function choose(label: string) {
    fireEvent.change(screen.getByLabelText("Your age group"), {
      target: { value: { "18 or older": "18_plus", "16–17": "16_to_17", "Under 13": "under_13" }[label] },
    });
  }

  it("saves 18 or older and reopens the page", async () => {
    save.fn.mockResolvedValue({ ok: true, ageBand: "18_plus" });
    render(<AdultAgeGroupStep feature="Movement Lab" />);
    expect(screen.getByRole("button", { name: "Save age group" })).toBeDisabled();
    choose("18 or older");
    fireEvent.click(screen.getByRole("button", { name: "Save age group" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect((save.fn.mock.calls[0][0] as FormData).get("ageBand")).toBe("18_plus");
  });

  it("asks for a guardian for 16 to 17 and keeps the page closed", async () => {
    save.fn.mockResolvedValue({ ok: true, ageBand: "16_to_17" });
    render(<AdultAgeGroupStep feature="Movement Lab" />);
    choose("16–17");
    expect(screen.getByLabelText("Parent or guardian's email")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Parent or guardian's email"), { target: { value: "p@example.test" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Save age group" }));
    expect(await screen.findByTestId("age-group-closed")).toHaveTextContent("18 and over");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the server's error", async () => {
    save.fn.mockResolvedValue({ ok: false, error: "Your age group is already on file. Contact support if it needs to change." });
    render(<AdultAgeGroupStep feature="Movement Lab" />);
    choose("18 or older");
    fireEvent.click(screen.getByRole("button", { name: "Save age group" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already on file");
  });
});
