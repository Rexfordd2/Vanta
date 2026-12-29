// @vitest-environment jsdom

/**
 * The analysis studio: the grade and live numbers drawn on the video, the
 * skeleton overlay, the scrubber with reps marked, the tabs, and the setup
 * folding away once a clip is read. Made-up pose only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { poseAt, skeletonDots, skeletonLines, MAX_BLEND_GAP_MS } from "@/lib/rep-analysis/pose-skeleton";
import { liveSampleAt, scoreToneLabel, ungradedReason } from "@/lib/rep-analysis/analysis-live";
import { mirroredAnchor, readJoints } from "@/lib/rep-analysis/rep-joints";
import { getRepAnalysisExercise } from "@/lib/rep-analysis/rep-analysis-exercises";
import { AnalysisTransport } from "@/components/rep-analysis/analysis-transport";
import { RepAnalysisPanel } from "@/components/rep-analysis/rep-analysis-panel";
import { RepAnalysisView } from "@/components/rep-analysis/rep-analysis-view";
import { EMPTY_COACH_REVIEW } from "@/lib/rep-analysis/coach-notes";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { SIZE, clip, frame, run, scoring } from "@/tests/fixtures/rep-analysis-fixture";

const extract = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/lib/capture/extract-client-pose-frames", () => ({
  extractClientPoseFromVideoFile: (...args: unknown[]) => extract.fn(...args),
}));

import { RepAnalysisScreen } from "@/components/rep-analysis/rep-analysis-screen";

afterEach(() => {
  cleanup();
  extract.fn.mockReset();
});

function at(t: number, x: number, extra: Record<string, { x: number; y: number; visibility?: number }> = {}): LandmarkFrame {
  return { frameIndex: t, timestampMs: t, landmarks: { left_knee: { x, y: 0.5, visibility: 0.9 }, ...extra } };
}

describe("skeleton overlay", () => {
  it("blends points between neighbouring frames by time", () => {
    const pose = poseAt([at(0, 0.2), at(100, 0.4)], 50);
    expect(pose?.landmarks.left_knee?.x).toBeCloseTo(0.3, 5);
  });

  it("draws the nearest frame across a gap instead of blending", () => {
    const pose = poseAt([at(0, 0.2), at(MAX_BLEND_GAP_MS + 100, 0.4)], 60);
    expect(pose?.landmarks.left_knee?.x).toBe(0.2);
  });

  it("keeps a point seen only in the nearer frame and drops one seen only in the farther", () => {
    const a = at(0, 0.2, { left_hip: { x: 0.5, y: 0.4 } });
    const b = at(100, 0.4, { right_hip: { x: 0.6, y: 0.4 } });
    const pose = poseAt([a, b], 20)!;
    expect(pose.landmarks.left_hip).toBeDefined();
    expect(pose.landmarks.right_hip).toBeUndefined();
  });

  it("draws only segments with both ends seen, by side", () => {
    const lines = skeletonLines(frame(0, 0, { drop: ["right_knee"] }));
    const ids = lines.map((l) => l.id);
    expect(ids).toContain("left_hip-left_knee");
    expect(ids).not.toContain("right_hip-right_knee");
    expect(ids).not.toContain("right_knee-right_ankle");
    expect(lines.find((l) => l.id === "left_shoulder-right_shoulder")?.side).toBe("centre");
    expect(lines.find((l) => l.id === "left_knee-left_ankle")?.side).toBe("left");
    expect(skeletonDots(lines).length).toBeGreaterThan(8);
    expect(skeletonLines(null)).toEqual([]);
  });
});

describe("joint markers", () => {
  it("sit on the side that was measured", () => {
    const exercise = getRepAnalysisExercise("basic-jump-takeoff")!;
    const f = frame(0, 0);
    // Left leg barely seen, so the knee is read on the right.
    f.landmarks.left_knee = { ...f.landmarks.left_knee!, visibility: 0.55 };
    f.landmarks.left_ankle = { ...f.landmarks.left_ankle!, visibility: 0.55 };
    const knee = readJoints(exercise, f, SIZE, null, "cm").find((r) => r.id === "knee")!;
    expect(knee.anchor).toEqual({ x: f.landmarks.right_knee!.x, y: f.landmarks.right_knee!.y });
    expect(mirroredAnchor("left_knee")).toBe("right_knee");
    expect(mirroredAnchor("nose")).toBe("nose");
  });
});

describe("live read-outs", () => {
  it("take the nearest travel sample and its direction, and nothing beyond the window", () => {
    const travel = [
      { timestampMs: 0, value: 0, speed: null },
      { timestampMs: 100, value: -4, speed: -0.8 },
      { timestampMs: 200, value: 2, speed: 1.2 },
    ];
    expect(liveSampleAt(travel, 110)).toEqual({ value: -4, speed: -0.8, direction: "down" });
    expect(liveSampleAt(travel, 190).direction).toBe("up");
    expect(liveSampleAt(travel, 900)).toEqual({ value: null, speed: null, direction: "still" });
  });

  it("say why there is no grade instead of leaving it blank", () => {
    expect(scoreToneLabel(null)).toBe("Not graded");
    expect(ungradedReason([])).toBe("No full rep found");
    const unscored = run({ analyze: () => scoring(70, [], false) });
    expect(ungradedReason(unscored.reps)).toMatch(/None of the 3 reps could be scored/);
  });
});

describe("studio view", () => {
  it("draws the set grade, rep, skeleton and live values on the video", () => {
    const a = run();
    render(<RepAnalysisView analysis={a} frames={clip(6)} videoUrl="blob:test" videoSize={SIZE} durationMs={6000} />);
    const stage = screen.getByTestId("analysis-stage");
    expect(within(stage).getByTestId("stage-grade")).toHaveTextContent("80/100");
    expect(within(stage).getByTestId("stage-rep")).toHaveTextContent("Rep 1 of 3");
    expect(within(stage).getByTestId("skeleton-overlay").querySelectorAll("line").length).toBeGreaterThan(10);
    expect(within(stage).getByTestId("joint-value-1")).toHaveTextContent(/°$/);
    expect(stage.querySelector("video")).not.toBeNull();
  });

  it("says Not graded on the video when no rep could be scored", () => {
    const a = run({ analyze: () => scoring(70, [], false) });
    render(<RepAnalysisView analysis={a} frames={clip(6)} videoUrl="blob:test" videoSize={SIZE} durationMs={6000} />);
    expect(screen.getByTestId("stage-grade")).toHaveTextContent("Not graded");
  });

  it("moves to a rep from the scrubber and hides the lines on request", () => {
    const a = run();
    render(<RepAnalysisView analysis={a} frames={clip(6)} videoUrl="blob:test" videoSize={SIZE} durationMs={6000} />);
    fireEvent.change(screen.getByLabelText("Position in clip"), { target: { value: "2200" } });
    expect(screen.getByTestId("stage-rep")).toHaveTextContent("Rep 2 of 3");
    fireEvent.click(screen.getByRole("button", { name: "Show lines on the video" }));
    expect(screen.queryByTestId("skeleton-overlay")).toBeNull();
  });
});

describe("transport", () => {
  it("marks each rep on the scrubber and cycles slow motion", () => {
    const a = run();
    const onRate = vi.fn();
    render(
      <AnalysisTransport
        playing={false}
        currentMs={0}
        durationMs={6000}
        reps={a.reps}
        rate={1}
        showSkeleton
        onTogglePlay={() => {}}
        onSeek={() => {}}
        onRate={onRate}
        onToggleSkeleton={() => {}}
      />
    );
    for (const rep of a.reps) expect(screen.getByTestId(`timeline-rep-${rep.index}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Playback speed 1x/ }));
    expect(onRate).toHaveBeenCalledWith(0.5);
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });
});

describe("panel tabs", () => {
  it("shows rep scores and the one fix first, then Live, Rep and Coach tabs", () => {
    const a = run();
    render(<RepAnalysisPanel analysis={a} currentMs={500} durationMs={6000} readings={[]} review={EMPTY_COACH_REVIEW} dispatch={() => {}} onSeek={() => {}} />);
    const tabs = within(screen.getByTestId("panel-tabs")).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Live", "Rep 1", "Coach"]);
    expect(screen.getByTestId("section-graph").closest("[role=tabpanel]")).not.toHaveAttribute("hidden");
    expect(screen.getByTestId("section-numbers").closest("[role=tabpanel]")).toHaveAttribute("hidden");
    fireEvent.click(tabs[1]!);
    expect(screen.getByTestId("section-numbers").closest("[role=tabpanel]")).not.toHaveAttribute("hidden");
    expect(screen.getByTestId("rep-cards").compareDocumentPosition(screen.getByTestId("panel-tabs")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("verdict-bar").compareDocumentPosition(screen.getByTestId("panel-tabs")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("screen", () => {
  it("folds the setup into one line once a clip is read, and New clip brings it back", async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:local"), revokeObjectURL: vi.fn() });
    extract.fn.mockResolvedValue({ ok: true, frames: clip(6), videoWidth: 1080, videoHeight: 1920, durationMs: 6000 });
    render(<RepAnalysisScreen savedHeightCm={172.7} experimentalAllowed={true} />);
    fireEvent.change(screen.getByLabelText("Choose a clip"), { target: { files: [new File(["x"], "clip.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getByTestId("rep-analysis-view")).toBeInTheDocument());
    expect(screen.getByTestId("rep-analysis-summary")).toHaveTextContent("172.7 cm");
    expect(screen.queryByText("Camera view")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New clip" }));
    expect(screen.getByText("Camera view")).toBeInTheDocument();
    expect(screen.queryByTestId("rep-analysis-view")).toBeNull();
  });
});
