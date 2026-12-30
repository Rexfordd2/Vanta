// @vitest-environment jsdom

/**
 * React game: Tap or Body input. Body is adults-only and behind its own switch;
 * tap play and the tap board do not change.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const fake = vi.hoisted(() => ({ start: vi.fn(), push: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: fake.push }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/nav/athlete-nav", () => ({ AthleteHeader: () => null }));
vi.mock("@/app/app/arena-pack-actions", () => ({
  startArenaPackAttemptAction: (input: unknown) => fake.start(input),
}));

import { ArenaPackHubScreen } from "@/components/arena/arena-pack-hub-screen";
import { reactBodyInputEnabled } from "@/config/feature-flags";
import { adultBetaAccess } from "@/lib/arena/adult-beta-access";

const readSrc = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

beforeEach(() => {
  fake.start.mockReset().mockResolvedValue({ ok: true, attemptId: "a1", playHref: "/app/arena/play/a1" });
  fake.push.mockReset();
});
afterEach(cleanup);

describe("React Tap or Body", () => {
  it("is off unless live camera, live movement games and its own switch are all on", () => {
    const off = { liveCamera: false, liveMovementGames: false, reactBodyInput: false };
    expect(reactBodyInputEnabled(off)).toBe(false);
    expect(reactBodyInputEnabled({ ...off, reactBodyInput: true })).toBe(false);
    expect(reactBodyInputEnabled({ ...off, liveCamera: true, reactBodyInput: true })).toBe(false);
    expect(reactBodyInputEnabled({ liveCamera: true, liveMovementGames: true, reactBodyInput: false })).toBe(false);
    expect(reactBodyInputEnabled({ liveCamera: true, liveMovementGames: true, reactBodyInput: true })).toBe(true);
  });

  it("defaults to off in a build with no switches set", async () => {
    vi.resetModules();
    const flags = await import("@/config/feature-flags");
    expect(flags.FLAGS.reactBodyInput).toBe(false);
    expect(flags.reactBodyInputEnabled()).toBe(false);
  });

  it("only offers Body to adults: under-18 and unknown ages are refused", () => {
    expect(adultBetaAccess("18_plus").allowed).toBe(true);
    expect(adultBetaAccess("16_to_17")).toMatchObject({ allowed: false, reason: "under_18" });
    expect(adultBetaAccess("under_13").allowed).toBe(false);
    expect(adultBetaAccess(null)).toMatchObject({ allowed: false, reason: "age_unknown" });
    const page = readSrc("src/app/app/arena/games/[gameSlug]/page.tsx");
    expect(page).toContain("reactBodyInputEnabled()");
    expect(page).toContain("bodyInputAvailable = access.allowed");
  });

  it("shows no input choice when Body is not available, and Start plays tap React", async () => {
    render(<ArenaPackHubScreen gameSlug="react" records={[]} />);
    expect(screen.queryByRole("radiogroup", { name: "Input" })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(fake.start).toHaveBeenCalledWith({ gameSlug: "react", optionId: null });
  });

  it("starts on Tap, and Body starts a Move on Cue practice session", async () => {
    render(<ArenaPackHubScreen gameSlug="react" records={[]} bodyInputAvailable />);
    expect(screen.getByRole("radiogroup", { name: "Input" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
    fireEvent.click(screen.getByText("Body"));
    expect(screen.getByText(/camera-estimated and kept on their own practice board/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start with body" }));
    });
    expect(fake.start).toHaveBeenCalledWith({ gameSlug: "move-on-cue", optionId: null });
    expect(fake.push).toHaveBeenCalledWith("/app/arena/play/a1");
  });

  it("keeps the tap board labelled apart from body practice results", () => {
    render(
      <ArenaPackHubScreen
        gameSlug="react"
        records={[{ label: "React", score: 700, comparableKey: "react|r|s|local_device|rounds=5" }]}
        bodyInputAvailable
      />
    );
    expect(screen.getByText("Personal best · tap")).toBeTruthy();
    expect(screen.getByText("300 ms")).toBeTruthy();
    expect(screen.getByText("Body practice results").getAttribute("href")).toBe("/app/arena/games/move-on-cue");
  });

  it("leaves the tap React game untouched", () => {
    const react = readSrc("src/lib/arena/react-game.ts");
    expect(react).toContain("REACT_ROUND_COUNT = 5");
    expect(react).toContain("REACT_HUMAN_FLOOR_MS = 100");
    const hub = readSrc("src/components/arena/arena-pack-hub-screen.tsx");
    expect(hub).toContain(': { gameSlug, optionId: selected?.id ?? null }');
  });
});
