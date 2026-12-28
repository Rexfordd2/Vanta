// @vitest-environment jsdom

/**
 * Rep Analysis screen with the pose extractor faked: the clip is read on the
 * device with the denser sampling option, exercises the live coach doesn't
 * cover are marked unavailable, and a clip that can't be tracked says why.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { clip } from "@/tests/fixtures/rep-analysis-fixture";
import { REP_ANALYSIS_SAMPLE_HZ } from "@/lib/capture/pose-stage-budgets";

const extract = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/lib/capture/extract-client-pose-frames", () => ({
  extractClientPoseFromVideoFile: (...args: unknown[]) => extract.fn(...args),
}));

import { RepAnalysisScreen, parseHeightCm } from "@/components/rep-analysis/rep-analysis-screen";

afterEach(() => {
  cleanup();
  extract.fn.mockReset();
});

describe("height entry", () => {
  it("takes cm or feet and inches, and refuses values outside 100 to 250 cm", () => {
    expect(parseHeightCm("ftin", "", "5", "8")).toBe(172.7);
    expect(parseHeightCm("cm", "180", "", "")).toBe(180);
    expect(parseHeightCm("cm", "18", "", "")).toBeNull();
    expect(parseHeightCm("ftin", "", "5", "13")).toBeNull();
  });
});

describe("Rep Analysis screen", () => {
  it("marks exercises the live coach doesn't cover as unavailable and offers no clip pick", () => {
    render(<RepAnalysisScreen savedHeightCm={null} experimentalAllowed={true} />);
    expect(screen.getByRole("button", { name: /Sprint Mechanics \(unavailable\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Sprint Mechanics/ }));
    expect(screen.getByTestId("rep-analysis-unavailable")).toBeInTheDocument();
    expect(screen.queryByLabelText("Choose a clip")).toBeNull();
  });

  it("needs the experimental switch for exercises still experimental", () => {
    render(<RepAnalysisScreen savedHeightCm={null} experimentalAllowed={false} />);
    expect(screen.getByTestId("rep-analysis-unavailable")).toBeInTheDocument();
  });

  it("reads a clip on the device with dense sampling and shows the analysis", async () => {
    const createUrl = vi.fn(() => "blob:local");
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
    extract.fn.mockResolvedValue({ ok: true, frames: clip(6), videoWidth: 1080, videoHeight: 1920, durationMs: 6000 });
    render(<RepAnalysisScreen savedHeightCm={172.7} experimentalAllowed={true} />);
    const file = new File(["x"], "clip.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByLabelText("Choose a clip"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId("rep-analysis-view")).toBeInTheDocument());
    expect(extract.fn).toHaveBeenCalledWith(file, expect.objectContaining({ movementId: "basic-jump-takeoff", cameraAngle: "side", denseSampleHz: REP_ANALYSIS_SAMPLE_HZ }));
    expect(createUrl).toHaveBeenCalledWith(file);
  });

  it("says why when the body can't be tracked", async () => {
    extract.fn.mockResolvedValue({ ok: false, frames: [], videoWidth: 0, videoHeight: 0, durationMs: 0 });
    render(<RepAnalysisScreen savedHeightCm={null} experimentalAllowed={true} />);
    fireEvent.change(screen.getByLabelText("Choose a clip"), { target: { files: [new File(["x"], "c.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getByText(/couldn't be tracked/)).toBeInTheDocument());
  });
});
