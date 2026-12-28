// @vitest-environment jsdom

/**
 * Live form coach (beta) on made-up pose frames only.
 *
 * These tests show the coach wiring is honest: it cues only what Vanta's
 * existing rule engine names, follows that engine's confidence routing, keeps
 * nothing, and stays off unless its switch and the adult gate allow it. They
 * say nothing about whether the cues are right for a real athlete on a phone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { LivePoseLandmarks, JointMapPoseSnapshot } from "@/lib/capture/capture-joint-map";
import type { LiveCaptureSession } from "@/lib/capture/media-recorder";
import type { MovementId } from "@/types/movements";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import {
  LIVE_FORM_COACH_TIMING,
  createLiveFormCoach,
  toLandmarkFrame,
  type LiveFormCoachAnalyze,
} from "@/lib/capture/live-form-coach";
import { liveFormCoachEnabled } from "@/config/feature-flags";
import {
  LIVE_FORM_COACH_BETA_NOTE,
  LiveFormCoachOverlay,
} from "@/components/athlete/live-form-coach-overlay";

function pt(x: number, y: number, visibility = 0.95) {
  return { x, y, visibility };
}

/** A made-up running pose that moves a little from frame to frame. */
function syntheticPose(i: number, visibility = 0.95): LivePoseLandmarks {
  const f = Math.sin(i / 5);
  const kneeY = 0.62 + 0.08 * f;
  const kneeX = 0.55 + 0.03 * f;
  return {
    nose: pt(0.52, 0.06, visibility),
    left_shoulder: pt(0.47, 0.2, visibility),
    right_shoulder: pt(0.57, 0.2, visibility),
    left_elbow: pt(0.4, 0.32, visibility),
    right_elbow: pt(0.62, 0.3, visibility),
    left_wrist: pt(0.36, 0.44, visibility),
    right_wrist: pt(0.66, 0.42, visibility),
    left_hip: pt(0.46, 0.52, visibility),
    right_hip: pt(0.54, 0.52, visibility),
    left_knee: pt(kneeX, kneeY, visibility),
    right_knee: pt(0.5, 0.72, visibility),
    left_ankle: pt(kneeX - 0.02, 0.82, visibility),
    right_ankle: pt(0.48, 0.87, visibility),
    left_heel: pt(kneeX - 0.03, 0.84, visibility),
    right_heel: pt(0.47, 0.89, visibility),
    left_foot_index: pt(kneeX, 0.85, visibility),
    right_foot_index: pt(0.5, 0.91, visibility),
  };
}

/** Pushes `count` frames 33 ms apart starting at `startMs`; returns the last timestamp. */
function feed(
  coach: ReturnType<typeof createLiveFormCoach>,
  count: number,
  startMs = 0,
  pose: (i: number) => LivePoseLandmarks = (i) => syntheticPose(i)
) {
  let t = startMs;
  for (let i = 0; i < count; i += 1) {
    t = startMs + i * 33;
    coach.push(pose(i), t);
  }
  return t;
}

describe("live form coach engine", () => {
  it("waits for enough recent pose before it judges anything", () => {
    const coach = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "side" });
    const t = feed(coach, MIN_FRAMES_REQUIRED - 1);
    expect(coach.tick(t).status).toBe("warming_up");
    expect(coach.tick(t).cue).toBeNull();
  });

  it("shows exactly the cue Vanta's existing rule engine names for the same frames", () => {
    const coach = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "side" });
    const t = feed(coach, 60);
    const state = coach.tick(t);

    // The same window, run straight through the production adapter.
    const windowFrames = Array.from({ length: 60 }, (_, i) =>
      toLandmarkFrame(syntheticPose(i), i, i * 33)
    ).filter((f) => f != null && f.timestampMs >= t - LIVE_FORM_COACH_TIMING.windowMs);
    const direct = productionHybridAdapter.analyze({
      repId: "direct",
      movementId: "sprint-mechanics",
      cameraAngle: "side",
      rawPayload: { poseFrames: windowFrames },
    });

    expect(direct.publishedToAthlete).toBe(true);
    expect(direct.primaryCue).not.toBeNull();
    expect(state.status).toBe("cue");
    expect(state.cue?.cueId).toBe(direct.primaryCue?.cueId);
    expect(state.cue?.faultId).toBe(direct.primaryFault?.faultId);
    expect(state.cue?.text).toBe(direct.primaryCue?.shortCue ?? direct.primaryCue?.athleteCue);
  });

  it("follows the engine's own confidence routing: an unpublished result gets no cue", () => {
    // The engine lowers confidence for a front view of this movement and
    // would not publish it, so the coach asks for a better view instead.
    const coach = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "front" });
    const t = feed(coach, 60);
    const state = coach.tick(t);
    expect(state.status).toBe("needs_better_view");
    expect(state.cue).toBeNull();
  });

  it("drops low-visibility joints and gives no cue when the body cannot be seen", () => {
    expect(toLandmarkFrame(syntheticPose(0, 0.1), 0, 0)).toBeNull();
    const coach = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "side" });
    const t = feed(coach, 60, 0, (i) => syntheticPose(i, 0.1));
    expect(coach.tick(t).cue).toBeNull();
    expect(coach.tick(t).status).toBe("warming_up");
  });

  it("holds a cue, then does not repeat the same cue during its cooldown", () => {
    const analyze = vi.fn<LiveFormCoachAnalyze>((input) =>
      productionHybridAdapter.analyze({
        repId: "x",
        movementId: input.movementId,
        cameraAngle: input.cameraAngle,
        rawPayload: { poseFrames: input.frames },
      })
    );
    const coach = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "side", analyze });
    let t = feed(coach, 60);
    const first = coach.tick(t);
    expect(first.status).toBe("cue");

    // Inside the hold: same cue, no new evaluation needed to keep it.
    t += LIVE_FORM_COACH_TIMING.cueHoldMs - 100;
    t = feed(coach, 3, t);
    expect(coach.tick(t).cue?.shownAtMs).toBe(first.cue?.shownAtMs);

    // After the hold but inside the cooldown, the same cue is not shown again.
    const afterHold = first.cue!.shownAtMs + LIVE_FORM_COACH_TIMING.cueHoldMs + 50;
    const fed = feed(coach, 60, afterHold);
    const later = coach.tick(fed);
    expect(later.cue).toBeNull();
    expect(later.status).toBe("watching");

    // After the cooldown it may come back.
    const afterCooldown = first.cue!.shownAtMs + LIVE_FORM_COACH_TIMING.sameCueCooldownMs + 50;
    const fed2 = feed(coach, 60, afterCooldown);
    expect(coach.tick(fed2).cue?.cueId).toBe(first.cue?.cueId);
  });

  it("runs the engine at most once per evaluation interval", () => {
    const analyze = vi.fn<LiveFormCoachAnalyze>((input) =>
      productionHybridAdapter.analyze({
        repId: "x",
        movementId: input.movementId,
        cameraAngle: input.cameraAngle,
        rawPayload: { poseFrames: input.frames },
      })
    );
    const coach = createLiveFormCoach({ movementId: "landing-mechanics", cameraAngle: "side", analyze });
    const t = feed(coach, 60);
    for (let k = 0; k < 4; k += 1) coach.tick(t + k * 200);
    expect(analyze).toHaveBeenCalledTimes(1);
    coach.tick(t + LIVE_FORM_COACH_TIMING.evaluateEveryMs);
    expect(analyze).toHaveBeenCalledTimes(2);
  });

  it("never judges across a tracking dropout or a long frame gap", () => {
    const analyze = vi.fn<LiveFormCoachAnalyze>(() => {
      throw new Error("should not run");
    });
    const coach = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "side", analyze });
    let t = feed(coach, 30);
    coach.push(null, t + 10); // tracking lost
    t = feed(coach, MIN_FRAMES_REQUIRED - 1, t + 20);
    expect(coach.tick(t).status).toBe("warming_up");

    const coach2 = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "side", analyze });
    let t2 = feed(coach2, 30);
    t2 = feed(coach2, MIN_FRAMES_REQUIRED - 1, t2 + LIVE_FORM_COACH_TIMING.maxFrameGapMs + 1);
    expect(coach2.tick(t2).status).toBe("warming_up");
    expect(analyze).not.toHaveBeenCalled();
  });

  it("keeps only the recent window and does not change the frames it is given", () => {
    const seen: number[] = [];
    const analyze = vi.fn<LiveFormCoachAnalyze>((input) => {
      seen.push(input.frames.length);
      const first = input.frames[0];
      expect(first.timestampMs).toBeGreaterThanOrEqual(
        input.frames[input.frames.length - 1].timestampMs - LIVE_FORM_COACH_TIMING.windowMs
      );
      return productionHybridAdapter.analyze({
        repId: "x",
        movementId: input.movementId,
        cameraAngle: input.cameraAngle,
        rawPayload: { poseFrames: input.frames },
      });
    });
    const coach = createLiveFormCoach({ movementId: "sprint-mechanics", cameraAngle: "side", analyze });
    const pose = syntheticPose(3);
    const before = JSON.stringify(pose);
    coach.push(pose, 0);
    const t = feed(coach, 300, 33);
    coach.tick(t);
    expect(JSON.stringify(pose)).toBe(before);
    // 2 s at 33 ms is about 61 frames; 10 s of frames were pushed.
    expect(seen[0]).toBeLessThanOrEqual(Math.ceil(LIVE_FORM_COACH_TIMING.windowMs / 33) + 1);
  });

  it("treats an engine error as no cue rather than failing the camera", () => {
    const coach = createLiveFormCoach({
      movementId: "sprint-mechanics",
      cameraAngle: "side",
      analyze: () => {
        throw new Error("boom");
      },
    });
    const t = feed(coach, 60);
    expect(coach.tick(t)).toMatchObject({ status: "needs_better_view", cue: null });
  });

  it("saves and sends nothing", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const coach = createLiveFormCoach({ movementId: "basic-jump-takeoff", cameraAngle: "side" });
    const t = feed(coach, 120);
    coach.tick(t);
    coach.reset();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(coach.state()).toMatchObject({ status: "warming_up", cue: null, evaluations: 0 });
  });
});

describe("live form coach switch", () => {
  it("needs both the live camera and its own switch", () => {
    expect(liveFormCoachEnabled({ liveCamera: false, liveFormCoach: false })).toBe(false);
    expect(liveFormCoachEnabled({ liveCamera: false, liveFormCoach: true })).toBe(false);
    expect(liveFormCoachEnabled({ liveCamera: true, liveFormCoach: false })).toBe(false);
    expect(liveFormCoachEnabled({ liveCamera: true, liveFormCoach: true })).toBe(true);
  });
});

describe("LiveFormCoachOverlay", () => {
  afterEach(() => cleanup());

  it("shows the cue text and the beta note", () => {
    render(
      <LiveFormCoachOverlay
        state={{
          status: "cue",
          cue: { cueId: "c", faultId: "f", faultName: "F", text: "Land soft.", shownAtMs: 0 },
          evaluations: 1,
        }}
      />
    );
    expect(screen.getByTestId("live-form-coach-cue")).toHaveTextContent("Land soft.");
    expect(screen.getByText(LIVE_FORM_COACH_BETA_NOTE)).toBeInTheDocument();
  });

  it("asks for a clearer view when the engine would not publish", () => {
    render(<LiveFormCoachOverlay state={{ status: "needs_better_view", cue: null, evaluations: 1 }} />);
    expect(screen.getByTestId("live-form-coach-cue")).toHaveTextContent(/clearer full-body view/);
  });
});

// ─── Panel wiring ─────────────────────────────────────────────────────────────

const requestMock = vi.hoisted(() => ({ fn: vi.fn<() => Promise<unknown>>() }));
const poseHook = vi.hoisted(() => ({
  onPoseChange: null as null | ((s: JointMapPoseSnapshot) => void),
}));

vi.mock("@/lib/capture/media-recorder", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/capture/media-recorder")>();
  return { ...actual, requestLiveCaptureSession: () => requestMock.fn() };
});

vi.mock("@/components/athlete/capture-joint-map-overlay", () => ({
  CaptureJointMapOverlay: (props: { onPoseChange?: (s: JointMapPoseSnapshot) => void }) => {
    poseHook.onPoseChange = props.onPoseChange ?? null;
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

function snapshot(landmarks: LivePoseLandmarks): JointMapPoseSnapshot {
  return {
    landmarks,
    quality: "good",
    visibleJointCount: 17,
    fullBodyVisible: true,
    headTorsoHipsVisible: true,
    anklesVisible: true,
    centered: true,
    tooClose: false,
    helperText: null,
  };
}

function renderPanel(formCoachEnabled: boolean) {
  return render(
    <LiveCapturePanel
      onFile={vi.fn()}
      busy={false}
      cameraAngle="side"
      cameraAngleLabel="Side"
      movementId={"sprint-mechanics" as MovementId}
      onUploadInstead={vi.fn()}
      onClose={vi.fn()}
      formCoachEnabled={formCoachEnabled}
    />
  );
}

describe("LiveCapturePanel with the form coach", () => {
  let clock = 0;
  beforeEach(() => {
    clock = 0;
    poseHook.onPoseChange = null;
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

  it("shows nothing when the switch or the adult gate leaves it off", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    renderPanel(false);
    await screen.findByTestId("capture-record-button");
    expect(screen.queryByTestId("live-form-coach")).toBeNull();
  });

  it("turns live pose into an on-screen cue from the existing engine", async () => {
    requestMock.fn.mockResolvedValue(fakeSession());
    renderPanel(true);
    await screen.findByTestId("capture-record-button");
    // The overlay mounts once the camera preview and pose hook are live, which
    // can be a tick after the record button; wait for it instead of racing it.
    await waitFor(() => expect(screen.getByTestId("live-form-coach-cue")).toHaveAttribute("data-status", "warming_up"));
    expect(poseHook.onPoseChange).not.toBeNull();

    act(() => {
      for (let i = 0; i < 60; i += 1) {
        clock = i * 33;
        poseHook.onPoseChange?.(snapshot(syntheticPose(i)));
      }
    });

    await waitFor(
      () => expect(screen.getByTestId("live-form-coach-cue")).toHaveAttribute("data-status", "cue"),
      { timeout: 2000 }
    );
    expect(screen.getByTestId("live-form-coach-cue").textContent?.length).toBeGreaterThan(0);
  });
});
