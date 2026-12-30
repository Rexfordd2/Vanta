// @vitest-environment jsdom

/**
 * Movement Lab screen with the pose extractor faked: the deck filters by
 * sport, Surprise me and Freestyle open an idea, a clip is read on the device
 * with dense sampling, and the takeaway shows a grade, tier, fix and reward.
 * A clip the camera can't follow says so and earns nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { REP_ANALYSIS_SAMPLE_HZ } from "@/lib/capture/pose-stage-budgets";
import { MOVEMENT_LAB_STORAGE_KEY } from "@/lib/movement-lab/rewards";
import { squats } from "@/tests/fixtures/movement-lab-fixture";

const extract = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/lib/capture/extract-client-pose-frames", () => ({
  extractClientPoseFromVideoFile: (...args: unknown[]) => extract.fn(...args),
}));

import { MovementLabScreen } from "@/components/movement-lab/movement-lab-screen";

beforeEach(() => {
  window.localStorage.clear();
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:local"), revokeObjectURL: vi.fn() });
});

afterEach(() => {
  cleanup();
  extract.fn.mockReset();
});

describe("Movement Lab screen", () => {
  it("shows the ideas deck and filters it by sport", () => {
    render(<MovementLabScreen />);
    const deck = screen.getByTestId("idea-deck");
    expect(within(deck).getByTestId("idea-bodyweight-squat")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Boxing" }));
    expect(within(deck).getByTestId("idea-shadow-boxing")).toBeInTheDocument();
    expect(within(deck).queryByTestId("idea-bodyweight-squat")).toBeNull();
  });

  it("opens straight to a linked idea, or to the deck for a sport, from a solo first session", () => {
    const { unmount } = render(<MovementLabScreen initialSport="Volleyball" initialIdeaId="approach-jump" />);
    expect(screen.getByTestId("idea-detail")).toHaveTextContent("Approach jump");
    unmount();
    render(<MovementLabScreen initialSport="Soccer" initialIdeaId="no-such-idea" />);
    const deck = screen.getByTestId("idea-deck");
    expect(within(deck).getByTestId("idea-toe-taps")).toBeInTheDocument();
    expect(within(deck).queryByTestId("idea-shadow-boxing")).toBeNull();
  });

  it("opens an idea from Surprise me and from Freestyle", () => {
    render(<MovementLabScreen rand={() => 0} />);
    fireEvent.click(screen.getByTestId("surprise-me"));
    expect(screen.getByTestId("idea-detail")).toHaveTextContent("Squat rhythm");
    fireEvent.click(screen.getByRole("button", { name: "All ideas" }));
    fireEvent.click(screen.getByTestId("freestyle"));
    expect(screen.getByTestId("idea-detail")).toHaveTextContent("Freestyle");
    expect(screen.getByLabelText("Film it now")).toHaveAttribute("capture", "environment");
  });

  it("grades a clip on the device and shows the takeaway and a first-take reward", async () => {
    extract.fn.mockResolvedValue({ ok: true, frames: squats(15, 1.5), videoWidth: 1000, videoHeight: 1000, durationMs: 15000 });
    render(<MovementLabScreen />);
    fireEvent.click(screen.getByTestId("idea-bodyweight-squat"));
    const file = new File(["x"], "clip.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByLabelText("Choose a clip"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId("lab-takeaway")).toBeInTheDocument());
    expect(extract.fn).toHaveBeenCalledWith(file, expect.objectContaining({ cameraAngle: "side", denseSampleHz: REP_ANALYSIS_SAMPLE_HZ }));
    expect(screen.getByTestId("lab-grade").textContent).toMatch(/^[SABCD]$/);
    expect(screen.getByTestId("lab-tier")).toHaveTextContent(/tier/);
    expect(screen.getByTestId("lab-reward")).toHaveTextContent("First take on Squat rhythm");
    expect(screen.getByTestId("lab-reward")).toHaveTextContent("First take");
    expect(window.localStorage.getItem(MOVEMENT_LAB_STORAGE_KEY)).toContain("bodyweight-squat");
  });

  it("says why when the body can't be tracked, and saves nothing", async () => {
    extract.fn.mockResolvedValue({ ok: false, frames: [], videoWidth: 0, videoHeight: 0, durationMs: 0 });
    render(<MovementLabScreen />);
    fireEvent.click(screen.getByTestId("freestyle"));
    fireEvent.change(screen.getByLabelText("Choose a clip"), { target: { files: [new File(["x"], "c.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getByText(/couldn't be tracked/)).toBeInTheDocument());
    expect(window.localStorage.getItem(MOVEMENT_LAB_STORAGE_KEY)).toBeNull();
  });

  it("shows Not graded with the reason, and no reward, when too little of the body was seen", async () => {
    const frames = squats(15, 1.5).map((f, i) => (i % 2 === 0 ? { ...f, landmarks: {} } : f));
    extract.fn.mockResolvedValue({ ok: true, frames, videoWidth: 1000, videoHeight: 1000, durationMs: 15000 });
    render(<MovementLabScreen />);
    fireEvent.click(screen.getByTestId("freestyle"));
    fireEvent.change(screen.getByLabelText("Choose a clip"), { target: { files: [new File(["x"], "c.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getByTestId("lab-not-graded")).toBeInTheDocument());
    expect(screen.queryByTestId("lab-reward")).toBeNull();
    expect(window.localStorage.getItem(MOVEMENT_LAB_STORAGE_KEY)).toBeNull();
  });
});
