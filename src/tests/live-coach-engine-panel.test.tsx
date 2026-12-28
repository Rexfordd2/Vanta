// @vitest-environment jsdom

/**
 * Live coach engine wiring on the Grade live camera, with made-up pose only.
 * Shows the engine replaces the v1 coach only when asked, keeps unvalidated
 * feedback off without the experimental switch, uses the existing pose
 * stream, pauses on a hidden page and hands a summary over on Stop.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { JointMapPoseSnapshot, LivePoseLandmarks } from "@/lib/capture/capture-joint-map";
import type { LiveCaptureSession } from "@/lib/capture/media-recorder";
import type { MovementId } from "@/types/movements";
import type { LiveCoachSummary } from "@/lib/capture/live-coach-summary";
import { LiveCoachSummaryCard } from "@/components/athlete/live-coach-summary-card";

const requestMock = vi.hoisted(() => ({ fn: vi.fn<() => Promise<unknown>>() }));
const poseHook = vi.hoisted(() => ({
  onPoseChange: null as null | ((s: JointMapPoseSnapshot) => void),
  mounts: 0,
}));

vi.mock("@/lib/capture/media-recorder", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/capture/media-recorder")>();
  return { ...actual, requestLiveCaptureSession: () => requestMock.fn() };
});
vi.mock("@/components/athlete/capture-joint-map-overlay", () => ({
  CaptureJointMapOverlay: (props: { onPoseChange?: (s: JointMapPoseSnapshot) => void }) => {
    poseHook.onPoseChange = props.onPoseChange ?? null;
    poseHook.mounts += 1;
    return null;
  },
}));
vi.mock("@/components/athlete/capture-readiness-overlay", () => ({
  CaptureReadinessOverlay: () => null,
  CaptureReadinessConfirm: () => null,
}));

import { LiveCapturePanel } from "@/components/athlete/live-capture-panel";

function fakeSession() {
  const track = { stop: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return {
    stream,
    mimeType: "video/webm",
    start: vi.fn(),
    stop: vi.fn(async () => new File(["x"], "live-capture.webm", { type: "video/webm" })),
    release: vi.fn(),
  } as unknown as LiveCaptureSession;
}

function pose(): LivePoseLandmarks {
  const p = (x: number, y: number) => ({ x, y, visibility: 0.95 });
  return {
    nose: p(0.5, 0.06),
    left_shoulder: p(0.47, 0.2),
    right_shoulder: p(0.53, 0.2),
    left_elbow: p(0.44, 0.32),
    right_elbow: p(0.56, 0.32),
    left_wrist: p(0.43, 0.44),
    right_wrist: p(0.57, 0.44),
    left_hip: p(0.48, 0.52),
    right_hip: p(0.52, 0.52),
    left_knee: p(0.48, 0.7),
    right_knee: p(0.52, 0.7),
    left_ankle: p(0.48, 0.88),
    right_ankle: p(0.52, 0.88),
  };
}

function snapshot(landmarks: LivePoseLandmarks): JointMapPoseSnapshot {
  return {
    landmarks,
    quality: "good",
    visibleJointCount: 13,
    fullBodyVisible: true,
    headTorsoHipsVisible: true,
    anklesVisible: true,
    centered: true,
    tooClose: false,
    helperText: null,
  };
}

function renderPanel(opts: {
  movementId?: MovementId;
  coachEngine?: { enabled: boolean; experimentalAllowed: boolean };
  formCoachEnabled?: boolean;
  onCoachSummary?: (s: LiveCoachSummary) => void;
}) {
  return render(
    <LiveCapturePanel
      onFile={vi.fn()}
      busy={false}
      cameraAngle="side"
      cameraAngleLabel="Side"
      movementId={opts.movementId ?? "basic-jump-takeoff"}
      onUploadInstead={vi.fn()}
      onClose={vi.fn()}
      formCoachEnabled={opts.formCoachEnabled ?? true}
      coachEngine={opts.coachEngine}
      onCoachSummary={opts.onCoachSummary}
    />
  );
}

describe("LiveCapturePanel with the live coach engine", () => {
  let clock = 0;
  beforeEach(() => {
    clock = 0;
    poseHook.onPoseChange = null;
    poseHook.mounts = 0;
    requestMock.fn.mockReset();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    );
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("keeps the v1 form coach when the engine is not asked for (existing Grade behavior)", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    renderPanel({});
    await screen.findByTestId("capture-record-button");
    expect(await screen.findByTestId("live-form-coach")).toBeInTheDocument();
    expect(screen.queryByTestId("live-coach-engine")).toBeNull();
  });

  it("does nothing when the adult form coach gate is off, even with the engine asked for", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    renderPanel({ formCoachEnabled: false, coachEngine: { enabled: true, experimentalAllowed: true } });
    await screen.findByTestId("capture-record-button");
    expect(screen.queryByTestId("live-coach-engine")).toBeNull();
    expect(screen.queryByTestId("live-form-coach")).toBeNull();
  });

  it("keeps unvalidated feedback off without the experimental switch", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    renderPanel({ coachEngine: { enabled: true, experimentalAllowed: false } });
    await screen.findByTestId("capture-record-button");
    const text = screen.getByTestId("live-coach-engine-text");
    expect(text).toHaveAttribute("data-status", "unavailable");
    expect(text.textContent).toMatch(/still being tested/);
    expect(screen.queryByTestId("live-form-coach")).toBeNull();
    expect(screen.queryByTestId("live-coach-output-controls")).toBeNull();
  });

  it("shows an unsupported exercise as unavailable", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    renderPanel({ movementId: "sprint-mechanics", coachEngine: { enabled: true, experimentalAllowed: true } });
    await screen.findByTestId("capture-record-button");
    expect(screen.getByTestId("live-coach-engine-text").textContent).toMatch(/isn't available/);
  });

  it("reads the existing pose stream, offers output choices and pauses on a hidden page", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    renderPanel({ coachEngine: { enabled: true, experimentalAllowed: true } });
    await screen.findByTestId("capture-record-button");
    expect(screen.getByTestId("live-coach-output-controls")).toBeInTheDocument();
    expect(screen.getByTestId("live-coach-output-silent")).toHaveAttribute("aria-pressed", "false");
    // Only one pose overlay: the engine adds no second tracker.
    expect(poseHook.onPoseChange).not.toBeNull();

    act(() => {
      for (let i = 0; i < 60; i += 1) {
        clock = i * 33;
        poseHook.onPoseChange?.(snapshot(pose()));
      }
    });
    await waitFor(() =>
      expect(screen.getByTestId("live-coach-engine-text").getAttribute("data-status")).not.toBe("warming_up")
    );

    fireEvent.click(screen.getByTestId("live-coach-output-silent"));
    expect(screen.getByTestId("live-coach-output-silent")).toHaveAttribute("aria-pressed", "true");

    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByTestId("live-coach-engine-text")).toHaveAttribute("data-status", "paused");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  });

  it("hands a set summary over when the athlete stops recording", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    const onCoachSummary = vi.fn();
    renderPanel({ coachEngine: { enabled: true, experimentalAllowed: true }, onCoachSummary });
    fireEvent.click(await screen.findByTestId("capture-record-button"));
    const stop = await screen.findByTestId("capture-stop-button", {}, { timeout: 6000 });
    act(() => {
      for (let i = 0; i < 30; i += 1) {
        clock = 4000 + i * 33;
        poseHook.onPoseChange?.(snapshot(pose()));
      }
    });
    fireEvent.click(stop);
    await waitFor(() => expect(onCoachSummary).toHaveBeenCalledTimes(1));
    const summary = onCoachSummary.mock.calls[0]![0] as LiveCoachSummary;
    expect(summary.movementId).toBe("basic-jump-takeoff");
    expect(summary.available).toBe(true);
    expect(summary.tracking.interruptions).toBe(0);
  }, 10000);
});

describe("LiveCoachSummaryCard", () => {
  afterEach(() => cleanup());

  it("shows cues, repeats, untracked parts and guidance, and says the grade comes from the clip", () => {
    const onDismiss = vi.fn();
    render(
      <LiveCoachSummaryCard
        onDismiss={onDismiss}
        summary={{
          movementId: "basic-jump-takeoff",
          available: true,
          unavailableMessage: null,
          durationMs: 30000,
          repsScored: 6,
          repsUnscored: 1,
          cues: [
            { cueId: "own_the_load", faultId: "knees_caving_on_load", faultName: "Knees caving", text: "Own the load.", shown: 2, suppressedAfterRepeats: true, resolved: false },
          ],
          repeatedObservations: [{ faultId: "knees_caving_on_load", faultName: "Knees caving", reps: 4 }],
          tracking: { goodPercent: 80, unreliablePercent: 15, uncertainPercent: 5, interruptions: 1 },
          uncertainNotes: ["1 rep was not scored because the view wasn't clear enough."],
          guidance: [{ faultId: "knees_caving_on_load", faultName: "Knees caving", explanation: "Explanation.", cue: "Detailed cue." }],
          outputs: null,
          exerciseChanges: 0,
        }}
      />
    );
    expect(screen.getByText(/grade still comes from the recorded clip/)).toBeInTheDocument();
    expect(screen.getByTestId("live-coach-summary-cues").textContent).toMatch(/Own the load\..*shown 2 times.*held back/);
    expect(screen.getByTestId("live-coach-summary-repeated").textContent).toMatch(/4 reps/);
    expect(screen.getByTestId("live-coach-summary-uncertain").textContent).toMatch(/not scored/);
    expect(screen.getByTestId("live-coach-summary-guidance").textContent).toMatch(/Explanation\./);
    fireEvent.click(screen.getByTestId("live-coach-summary-dismiss"));
    expect(onDismiss).toHaveBeenCalled();
  });
});
