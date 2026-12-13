import { describe, expect, it } from "vitest";

import { computeRegionCoverage, meanVisibility } from "@/lib/motion-capture/anatomy";
import {
  CAPTURE_PROFILES,
  cameraViewFromAngle,
  resolveCaptureProfile,
} from "@/lib/motion-capture/capture-profiles";
import { EXERCISE_TYPE_TO_MOVEMENT } from "@/lib/game/challenge-movement-map";
import { TRAINING_GAME_CHALLENGES } from "@/lib/game/training-game-config";
import {
  analysisDimensions,
  classifyDeviceTier,
  resolveProcessingBudget,
} from "@/lib/motion-capture/device-capability";
import {
  estimateFrameRateFromPresentedTimes,
  snapFrameRate,
} from "@/lib/motion-capture/frame-rate";
import { findMotionWindows, intervalSpeed, scanMotion } from "@/lib/motion-capture/motion-energy";
import {
  COARSE_BUDGET_SHARE,
  frameCenterMs,
  frameCount,
  planCoarsePass,
  planDensePass,
} from "@/lib/motion-capture/sampling-planner";
import { toLegacyLandmarkFrames } from "@/lib/motion-capture/legacy-adapter";
import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";
import type { MotionFrame } from "@/lib/motion-capture/types";
import { syntheticPose } from "./fakes";
import { containment, poseBox, selectPrimaryPose } from "@/lib/motion-capture/pose-selection";
import { assessSubjectFraming, markCollapsedPoses } from "@/lib/motion-capture/subject-framing";

function frameAt(t: number, opts: Parameters<typeof syntheticPose>[1] = {}): MotionFrame {
  const pts = syntheticPose(t, opts);
  const landmarks: MotionFrame["landmarks"] = {};
  BLAZEPOSE_LANDMARK_KEYS.forEach((k, i) => (landmarks[k] = pts[i]!));
  return {
    frameIndex: 0,
    requestedTimestampMs: t,
    timestampMs: t,
    timestampSource: "presented_media_time",
    pass: "coarse",
    poseCount: 1,
    otherPeopleCount: 0,
    framing: "full",
    landmarks,
    trackingConfidence: 0.9,
    inferenceMs: 1,
  };
}

describe("sampling planner", () => {
  it("places coarse samples on source-frame centres and inside the clip", () => {
    const plan = planCoarsePass(3000, 30, { coarseRateHz: 6 }, 360);
    expect(plan.rateHz).toBe(6);
    for (const s of plan.samples) {
      expect(s.timestampMs).toBeCloseTo(frameCenterMs(s.frameNumber, 30), 6);
      expect(s.frameNumber).toBeLessThan(frameCount(3000, 30));
    }
    expect(plan.samples).toHaveLength(18);
  });

  it("caps the coarse scan to its share of the frame budget on long clips", () => {
    const plan = planCoarsePass(90_000, 30, { coarseRateHz: 6 }, 180);
    expect(plan.samples.length).toBeLessThanOrEqual(Math.floor(180 * COARSE_BUDGET_SHARE));
    expect(plan.rateHz).toBeLessThan(6);
  });

  it("never plans a dense rate above the source frame rate", () => {
    const dense = planDensePass(
      [{ startMs: 0, endMs: 1000, reason: "motion_energy" }],
      2000,
      30,
      { targetDenseRateHz: 60 },
      1000,
      new Set()
    );
    expect(dense.rateHz).toBe(30);
    const frames = new Set(dense.samples.map((s) => s.frameNumber));
    expect(frames.size).toBe(dense.samples.length);
  });

  it("excludes coarse frames and lowers the rate evenly when over budget", () => {
    const coarse = new Set([5, 10, 15]);
    const dense = planDensePass(
      [{ startMs: 0, endMs: 2000, reason: "motion_energy" }],
      4000,
      60,
      { targetDenseRateHz: 60 },
      40,
      coarse
    );
    expect(dense.budgetLimited).toBe(true);
    expect(dense.samples.length).toBeLessThanOrEqual(40);
    expect(dense.samples.some((s) => coarse.has(s.frameNumber))).toBe(false);
    // Even coverage: samples reach the end of the window rather than stopping early.
    expect(dense.samples[dense.samples.length - 1]!.timestampMs).toBeGreaterThan(1800);
  });
});

describe("motion energy", () => {
  it("finds a window around the fast segment and none in a still clip", () => {
    const frames = [0, 200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200].map((t) => frameAt(t));
    const windows = findMotionWindows(scanMotion(frames, 9 / 16), 3000, { absoluteFloor: 0.6 });
    expect(windows.length).toBe(1);
    expect(windows[0]!.startMs).toBeLessThanOrEqual(1000);
    expect(windows[0]!.endMs).toBeGreaterThanOrEqual(1600);
    expect(windows[0]!.endMs).toBeLessThan(2200);

    const still = [0, 200, 400, 600].map((t) => frameAt(t, { motion: () => 0 }));
    expect(findMotionWindows(scanMotion(still, 9 / 16), 1000, { absoluteFloor: 0.6 })).toEqual([]);
  });

  it("is independent of how large the athlete appears (camera distance)", () => {
    const near = intervalSpeed(frameAt(1100), frameAt(1300), 1);
    const far = intervalSpeed(frameAt(1100, { scale: 0.5, motion: (t) => (t < 1000 ? 0 : ((Math.min(t, 1600) - 1000) / 600) * 0.15) }), frameAt(1300, { scale: 0.5, motion: (t) => (t < 1000 ? 0 : ((Math.min(t, 1600) - 1000) / 600) * 0.15) }), 1);
    expect(near).not.toBeNull();
    expect(far).toBeCloseTo(near!, 1);
  });

  it("refuses to measure speed when key landmarks are not visible", () => {
    expect(intervalSpeed(frameAt(0, { visibility: 0.1 }), frameAt(200, { visibility: 0.1 }), 1)).toBeNull();
  });
});

describe("frame rate estimation", () => {
  it("measures common rates from presented frame times", () => {
    const at30 = Array.from({ length: 12 }, (_, i) => Math.floor((i * 7) / (1000 / 30)) * (1000 / 30));
    expect(estimateFrameRateFromPresentedTimes(at30)).toMatchObject({ rateHz: 30, source: "measured_presented_frames" });
    const at5994 = Array.from({ length: 6 }, (_, i) => (i * 1001) / 60);
    expect(estimateFrameRateFromPresentedTimes(at5994).rateHz).toBe(59.94);
  });

  it("falls back to an explicit assumption when frames cannot be measured", () => {
    expect(estimateFrameRateFromPresentedTimes([100, 100, 100])).toMatchObject({
      rateHz: 30,
      source: "assumed_nominal",
    });
    expect(snapFrameRate(27.3)).toBe(27.3);
  });
});

describe("anatomy coverage", () => {
  it("counts frames without a pose against coverage and never treats absent points as visible", () => {
    const f = frameAt(0);
    delete f.landmarks.left_heel;
    const cov = computeRegionCoverage([f, frameAt(33)], 4);
    expect(cov.find((c) => c.region === "heels_toes")!.coverage).toBe(0.25);
    expect(cov.find((c) => c.region === "hips")!.coverage).toBe(0.5);
    expect(meanVisibility({}, ["left_hip"])).toBe(0);
  });
});

describe("capture profiles", () => {
  it("covers every training-game exercise type with its own capture profile (not its scoring proxy)", () => {
    for (const type of Object.keys(EXERCISE_TYPE_TO_MOVEMENT)) {
      expect(CAPTURE_PROFILES[`exercise:${type}`], type).toBeDefined();
    }
    for (const ch of TRAINING_GAME_CHALLENGES) {
      expect(resolveCaptureProfile({ exerciseType: ch.exerciseType }).id).toBe(`exercise:${ch.exerciseType}`);
    }
    expect(resolveCaptureProfile({ exerciseType: "squat", movementId: "landing-mechanics" }).motionClass).toBe("controlled");
  });

  it("maps camera angles to views", () => {
    expect(cameraViewFromAngle("side")).toBe("sagittal");
    expect(cameraViewFromAngle("front")).toBe("frontal");
    expect(cameraViewFromAngle("three_quarter")).toBe("oblique");
    expect(cameraViewFromAngle(undefined)).toBe("unknown");
  });

  it("keeps React as a non-camera measurement", () => {
    expect(CAPTURE_PROFILES["arena:react"]!.cameraBased).toBe(false);
  });
});

describe("device budgets", () => {
  it("classifies tiers conservatively", () => {
    expect(classifyDeviceTier({ userAgent: "iPhone", hardwareConcurrency: 4 })).toBe("low");
    expect(classifyDeviceTier({ userAgent: "Android Mobile", hardwareConcurrency: 8, deviceMemoryGb: 8 })).toBe("mid");
    expect(classifyDeviceTier({ userAgent: "Macintosh", hardwareConcurrency: 10 })).toBe("high");
    expect(resolveProcessingBudget({}, { tier: "low" }).maxProcessedFrames).toBe(180);
  });

  it("downscales the analysis canvas without changing aspect ratio", () => {
    expect(analysisDimensions(1080, 1920, 960)).toEqual({ width: 540, height: 960 });
    expect(analysisDimensions(640, 360, 960)).toEqual({ width: 640, height: 360 });
  });
});

describe("legacy adapter", () => {
  it("produces strictly increasing, re-indexed frames using only observed frames", () => {
    const frames = [frameAt(33.3), frameAt(33.4), frameAt(66.7), frameAt(100)];
    const out = toLegacyLandmarkFrames({ frames });
    expect(out.map((f) => f.timestampMs)).toEqual([33, 67, 100]);
    expect(out.map((f) => f.frameIndex)).toEqual([0, 1, 2]);
  });

  it("thins evenly under the sidecar byte cap and never synthesizes frames", () => {
    const frames = Array.from({ length: 400 }, (_, i) => frameAt(i * 33.4));
    const full = toLegacyLandmarkFrames({ frames }, { maxBytes: Number.MAX_SAFE_INTEGER });
    const capped = toLegacyLandmarkFrames({ frames }, { maxBytes: 200_000 });
    expect(new TextEncoder().encode(JSON.stringify(capped)).length).toBeLessThanOrEqual(200_000);
    const originalTimes = new Set(full.map((f) => f.timestampMs));
    expect(capped.every((f) => originalTimes.has(f.timestampMs))).toBe(true);
    expect(capped[capped.length - 1]!.timestampMs).toBeGreaterThan(full[full.length - 1]!.timestampMs * 0.9);
  });
});

describe("pose selection", () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => [
    { x: x0, y: y0, visibility: 0.9 },
    { x: x1, y: y1, visibility: 0.9 },
  ];

  it("takes the larger pose as the athlete whatever order the provider uses", () => {
    const athlete = box(0.3, 0.3, 0.6, 0.55);
    const ghost = box(0.4, 0.45, 0.5, 0.5);
    expect(selectPrimaryPose([{ landmarks: ghost }, { landmarks: athlete }])).toEqual({
      primaryIndex: 1,
      otherPeople: 0,
      duplicates: 1,
    });
  });

  it("counts a pose standing clear of the athlete as another person", () => {
    const athlete = box(0.1, 0.3, 0.35, 0.55);
    const other = box(0.6, 0.32, 0.82, 0.54);
    expect(selectPrimaryPose([{ landmarks: athlete }, { landmarks: other }])).toMatchObject({
      primaryIndex: 0,
      otherPeople: 1,
      duplicates: 0,
    });
  });

  it("ignores low-visibility points when sizing a pose and handles empty poses", () => {
    expect(poseBox([{ x: 0, y: 0, visibility: 0.1 }])).toBeNull();
    expect(selectPrimaryPose([{ landmarks: [] }])).toEqual({ primaryIndex: -1, otherPeople: 0, duplicates: 0 });
    expect(containment({ x0: 0, y0: 0, x1: 1, y1: 1 }, { x0: 0.5, y0: 0.5, x1: 1.5, y1: 1.5 })).toBeCloseTo(0.25, 5);
  });
});

describe("subject framing", () => {
  const pose = (dx: number) => {
    const pts = syntheticPose(0, { motion: () => dx });
    const rec: Record<string, { x: number; y: number; visibility?: number }> = {};
    BLAZEPOSE_LANDMARK_KEYS.forEach((k, i) => (rec[k] = pts[i]!));
    return rec;
  };

  it("passes a body wholly inside the picture, even with a hidden far-side limb", () => {
    const rec = pose(0);
    rec.right_ankle = { ...rec.right_ankle!, visibility: 0.05 };
    expect(assessSubjectFraming(rec).framing).toBe("full");
  });

  it("flags a body running past the edge of the picture and names the cut-off points", () => {
    const rec = pose(0);
    rec.left_ankle = { ...rec.left_ankle!, x: 1.04 };
    rec.left_knee = { ...rec.left_knee!, x: 1.01 };
    const a = assessSubjectFraming(rec);
    expect(a.framing).toBe("partial");
    expect(a.outside.sort()).toEqual(["left_ankle", "left_knee"]);
  });

  it("flags a skeleton collapsed far below the athlete's size, though it sits inside the picture", () => {
    const frames = [0, 33, 67, 100, 133, 167].map((t) => frameAt(t));
    const blob = frames[1]!;
    for (const p of Object.values(blob.landmarks)) {
      p.x = 0.95 + (p.x - 0.5) * 0.1;
      p.y = 0.4 + (p.y - 0.5) * 0.1;
    }
    expect(assessSubjectFraming(blob.landmarks).framing).toBe("full");
    expect(markCollapsedPoses(frames, 9 / 16)).toBe(1);
    expect(blob).toMatchObject({ framing: "partial", partialReason: "collapsed" });
    expect(frames.filter((f) => f.framing === "full")).toHaveLength(5);
  });

  it("doesn't judge size with too few whole-body frames", () => {
    const frames = [0, 33, 67].map((t) => frameAt(t));
    for (const p of Object.values(frames[0]!.landmarks)) p.x = 0.5 + (p.x - 0.5) * 0.1;
    expect(markCollapsedPoses(frames, 1)).toBe(0);
  });

  it("flags a pose missing an outline landmark", () => {
    const rec = pose(0);
    delete rec.nose;
    expect(assessSubjectFraming(rec)).toMatchObject({ framing: "partial", absent: ["nose"] });
  });
});
