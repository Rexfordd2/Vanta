import { describe, expect, it } from "vitest";

import { runMotionCapture } from "@/lib/motion-capture/capture-engine";
import { motionResultToLegacy } from "@/lib/motion-capture/legacy-extraction-bridge";
import { selectVerificationFrames } from "@/lib/motion-capture/verification-frames";
import { toLegacyLandmarkFrames } from "@/lib/motion-capture/legacy-adapter";
import { preparePoseSidecarPayload } from "@/lib/capture/pose-sidecar-contract";
import { POSE_HARD_MAX_SAMPLES } from "@/lib/capture/pose-stage-budgets";
import { buildDeps, createFakeProvider, createFakeSource, syntheticPose, videoFile } from "./fakes";

const SPRINT = { movementId: "first-step-acceleration", cameraAngle: "side" };

describe("V2 motion capture engine", () => {
  it("measures the frame rate, densifies the motion window and stores presented timestamps", async () => {
    const src = createFakeSource({ durationMs: 3000, fps: 30 });
    const prov = createFakeProvider(src.currentMs);
    const deps = buildDeps(src, prov);
    const result = await runMotionCapture(videoFile(), { ...SPRINT, budget: { tier: "high" } }, deps);

    expect(result.ok).toBe(true);
    const s = result.session!;
    const m = result.metrics!;
    expect(s.video.frameRateSource).toBe("measured_presented_frames");
    expect(s.video.sourceFrameRateHz).toBe(30);
    expect(s.sampling.denseWindows.length).toBeGreaterThan(0);
    expect(s.sampling.denseWindows[0]!.reason).toBe("motion_energy");
    expect(m.presentedTimestampFraction).toBe(1);
    // Every source frame inside the window is analysed (30 fps cap), outside only the coarse scan.
    expect(m.denseWindowSampleRateHz!).toBeGreaterThan(25);
    expect(m.processedFrameCount).toBeGreaterThan(POSE_HARD_MAX_SAMPLES);
    expect(m.processedFrameCount).toBeLessThanOrEqual(m.sourceFrameCountEstimate);
    // Timestamps strictly increase and are real decoded frame times on the 30 fps grid.
    const ts = s.frames.map((f) => f.timestampMs);
    for (let i = 1; i < ts.length; i++) expect(ts[i]!).toBeGreaterThan(ts[i - 1]!);
    for (const t of ts) expect(Math.abs((t * 30) / 1000 - Math.round((t * 30) / 1000))).toBeLessThan(1e-6);
    expect(s.equipment.every((e) => e.status === "not_tracked_no_validated_detector")).toBe(true);
  });

  it("records frames with no detected pose as missing and never fills them", async () => {
    const src = createFakeSource({ durationMs: 3000, fps: 30 });
    const prov = createFakeProvider(src.currentMs, {
      poseAt: (t) => (t >= 1200 && t <= 1400 ? [] : [{ landmarks: syntheticPose(t) }]),
    });
    const result = await runMotionCapture(videoFile(), { ...SPRINT, budget: { tier: "high" } }, buildDeps(src, prov));
    const s = result.session!;
    expect(s.frames.some((f) => f.timestampMs >= 1200 && f.timestampMs <= 1400)).toBe(false);
    const gap = s.missingFrames.filter((f) => f.reason === "no_pose");
    expect(gap.length).toBeGreaterThan(0);
    expect(result.metrics!.trackingCoverage).toBeLessThan(1);
    expect(result.metrics!.failures.no_pose).toBe(gap.length);
  });

  it("reports a broken model as inference_failed, not as nobody in frame", async () => {
    const src = createFakeSource({ durationMs: 2000, fps: 30 });
    const prov = createFakeProvider(src.currentMs, {
      poseAt: () => {
        throw new Error("WebGL unavailable");
      },
    });
    const result = await runMotionCapture(videoFile(), SPRINT, buildDeps(src, prov));
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("inference_failed");
    expect(result.session!.frames).toHaveLength(0);
    expect(result.metrics!.failures.inference_failed).toBeGreaterThan(0);
    expect(motionResultToLegacy(result).reason).toBe("mediapipe_init_failed");
  });

  it("drops duplicate decoded frames instead of counting them twice", async () => {
    // Stutter: frames between 1100 and 1300 ms all present as the 1100 ms frame.
    const src = createFakeSource({
      durationMs: 3000,
      fps: 30,
      remapPresented: (ms) => (ms > 1100 && ms < 1300 ? 1100 : ms),
    });
    const prov = createFakeProvider(src.currentMs);
    const result = await runMotionCapture(videoFile(), { ...SPRINT, budget: { tier: "high" } }, buildDeps(src, prov));
    const s = result.session!;
    const at1100 = s.frames.filter((f) => Math.abs(f.timestampMs - 1100) < 0.5);
    expect(at1100.length).toBeLessThanOrEqual(1);
    expect(result.metrics!.failures.duplicate_presented_frame).toBeGreaterThan(0);
  });

  it("labels timestamps as seek-reported and the frame rate as assumed when frame times are unavailable", async () => {
    const src = createFakeSource({ durationMs: 3000, fps: 30, presentedTimes: false });
    const prov = createFakeProvider(src.currentMs);
    const result = await runMotionCapture(videoFile(), SPRINT, buildDeps(src, prov));
    expect(result.session!.video.frameRateSource).toBe("assumed_nominal");
    expect(result.metrics!.presentedTimestampFraction).toBe(0);
    expect(result.session!.frames.every((f) => f.timestampSource === "seek_reported")).toBe(true);
  });

  it("initializes the provider once and releases provider, video and canvas exactly once", async () => {
    const src = createFakeSource();
    const prov = createFakeProvider(src.currentMs);
    const deps = buildDeps(src, prov);
    await runMotionCapture(videoFile(), SPRINT, deps);
    expect(prov.inits()).toBe(1);
    expect(prov.releases()).toBe(1);
    expect(src.closed()).toBe(1);
    expect(deps.surface.released()).toBe(true);
  });

  it("returns aborted and still releases resources when the user navigates away", async () => {
    const src = createFakeSource({ durationMs: 3000 });
    const abort = new AbortController();
    const prov = createFakeProvider(src.currentMs, {
      poseAt: (t) => {
        if (prov.detects.length > 10) abort.abort();
        return [{ landmarks: syntheticPose(t) }];
      },
    });
    const deps = buildDeps(src, prov);
    const result = await runMotionCapture(videoFile(), { ...SPRINT, signal: abort.signal }, deps);
    expect(result).toMatchObject({ ok: false, reason: "aborted" });
    expect(src.closed()).toBe(1);
    expect(prov.releases()).toBe(1);
  });

  it("stops at the time budget, keeps the evidence it has and says the plan was truncated", async () => {
    const src = createFakeSource({ durationMs: 3000 });
    const prov = createFakeProvider(src.currentMs);
    let clock = 0;
    const deps = buildDeps(src, prov, { now: () => (clock += 20) });
    const result = await runMotionCapture(
      videoFile(),
      { ...SPRINT, budget: { tier: "high", loopBudgetMs: 3000 } },
      deps
    );
    expect(result.session!.sampling.budgetTruncated).toBe(true);
    expect(result.session!.frames.length).toBeGreaterThan(0);
    expect(src.closed()).toBe(1);
  });

  it("respects the device frame budget", async () => {
    const src = createFakeSource({ durationMs: 20_000, fps: 60, remapPresented: undefined });
    const prov = createFakeProvider(src.currentMs, {
      poseAt: (t) => [{ landmarks: syntheticPose(t, { motion: (x) => (x / 1000) * 0.05 }) }],
    });
    const result = await runMotionCapture(videoFile(), { ...SPRINT, budget: { tier: "low" } }, buildDeps(src, prov));
    expect(result.metrics!.processedFrameCount).toBeLessThanOrEqual(180);
  });

  it("does not open the video when the model cannot initialize", async () => {
    const src = createFakeSource();
    const prov = createFakeProvider(src.currentMs, { initResult: { ok: false, reason: "mediapipe_init_failed" } });
    const deps = buildDeps(src, prov);
    const result = await runMotionCapture(videoFile(), SPRINT, deps);
    expect(result).toMatchObject({ ok: false, reason: "mediapipe_init_failed", session: null });
    expect(deps.opened()).toBe(0);
  });

  it("rejects clips over 90 s and unsupported files before sampling", async () => {
    const long = createFakeSource({ durationMs: 95_000 });
    const p1 = createFakeProvider(long.currentMs);
    expect((await runMotionCapture(videoFile(), SPRINT, buildDeps(long, p1))).reason).toBe("clip_too_long");
    expect(long.seeks).toHaveLength(0);

    const src = createFakeSource();
    const p2 = createFakeProvider(src.currentMs);
    expect((await runMotionCapture(videoFile("clip.avi", "video/x-msvideo"), SPRINT, buildDeps(src, p2))).reason).toBe(
      "unsupported_mime"
    );
  });

  it("routes multi-person clips to review but keeps the session for inspection", async () => {
    const src = createFakeSource();
    // A second person standing well clear of the athlete.
    const prov = createFakeProvider(src.currentMs, {
      poseAt: (t) => [{ landmarks: syntheticPose(t) }, { landmarks: syntheticPose(t, { motion: () => 0.75 }) }],
    });
    const result = await runMotionCapture(videoFile(), SPRINT, buildDeps(src, prov));
    expect(result).toMatchObject({ ok: false, reason: "multiple_people" });
    expect(result.session).not.toBeNull();
    expect(result.metrics?.poseSelection.otherPersonFrames).toBeGreaterThan(0);
  });

  it("keeps half-in-shot frames out of the sidecar and reports a clip that never shows the whole body", async () => {
    // Walks into shot: the first second has the ankles past the right edge.
    const src = createFakeSource();
    const cutOff = (t: number) => {
      const pts = syntheticPose(t);
      return t < 1000 ? pts.map((p, i) => (i >= 25 ? { ...p, x: 1.05 } : p)) : pts;
    };
    const prov = createFakeProvider(src.currentMs, { poseAt: (t) => [{ landmarks: cutOff(t) }] });
    const result = await runMotionCapture(videoFile(), SPRINT, buildDeps(src, prov));
    expect(result.ok).toBe(true);
    const s = result.session!;
    const partial = s.frames.filter((f) => f.framing === "partial");
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.every((f) => f.timestampMs < 1000)).toBe(true);
    expect(result.metrics!.fullBodyFrameCount).toBe(s.frames.length - partial.length);
    const legacy = toLegacyLandmarkFrames(s);
    expect(legacy.length).toBe(result.metrics!.fullBodyFrameCount);
    expect(selectVerificationFrames(s).every((p) => p.frame.framing === "full")).toBe(true);

    const src2 = createFakeSource();
    const always = createFakeProvider(src2.currentMs, {
      poseAt: (t) => [{ landmarks: syntheticPose(t).map((p, i) => (i >= 25 ? { ...p, x: 1.05 } : p)) }],
    });
    const r2 = await runMotionCapture(videoFile(), SPRINT, buildDeps(src2, always));
    expect(r2).toMatchObject({ ok: false, reason: "subject_out_of_frame" });
    expect(motionResultToLegacy(r2).reason).toBe("insufficient_frames");
  });

  it("treats a small duplicate of the athlete as the same person and keeps the full-body pose", async () => {
    const src = createFakeSource();
    // As measured on the sled clip: a partial duplicate inside the athlete's box,
    // sometimes listed first by the provider.
    const prov = createFakeProvider(src.currentMs, {
      poseAt: (t) => {
        const full = { landmarks: syntheticPose(t) };
        // Shrink the athlete's own pose toward its centre: a partial copy inside its box.
        const cx = full.landmarks.reduce((a, l) => a + l.x, 0) / full.landmarks.length;
        const cy = full.landmarks.reduce((a, l) => a + l.y, 0) / full.landmarks.length;
        const ghost = {
          landmarks: full.landmarks.map((l) => ({ ...l, x: cx + (l.x - cx) * 0.3, y: cy + (l.y - cy) * 0.3 })),
        };
        return Math.round(t) % 2 === 0 ? [ghost, full] : [full, ghost];
      },
    });
    const result = await runMotionCapture(videoFile(), SPRINT, buildDeps(src, prov));
    expect(result.ok).toBe(true);
    const m = result.metrics!;
    expect(m.poseSelection.otherPersonFrames).toBe(0);
    expect(m.poseSelection.duplicatePoseFrames).toBe(m.processedFrameCount);
    // Every recorded frame carries the full-size pose, never the duplicate.
    const full = (t: number) => syntheticPose(t);
    for (const f of result.session!.frames) {
      const ankle = f.landmarks.left_ankle!;
      const expected = full(f.timestampMs)[27]!;
      expect(ankle.y).toBeCloseTo(expected.y, 5);
      expect(f.otherPeopleCount).toBe(0);
    }
  });

  it("falls back to a whole-clip dense pass for slow controlled movements below the motion floor", async () => {
    const src = createFakeSource({ durationMs: 4000 });
    const prov = createFakeProvider(src.currentMs, { poseAt: (t) => [{ landmarks: syntheticPose(t, { motion: () => 0 }) }] });
    const result = await runMotionCapture(
      videoFile(),
      { exerciseType: "squat", movementId: "landing-mechanics", cameraAngle: "side" },
      buildDeps(src, prov)
    );
    expect(result.session!.captureTargetId).toBe("exercise:squat");
    expect(result.session!.sampling.denseWindows[0]!.reason).toBe("whole_clip");
    expect(result.metrics!.effectiveSampleRateHz).toBeGreaterThanOrEqual(10);
  });
});

describe("V1 bridge and verification frames", () => {
  it("hands the existing sidecar a valid payload in the V1 result shape", async () => {
    const src = createFakeSource({ durationMs: 3000 });
    const prov = createFakeProvider(src.currentMs);
    const result = await runMotionCapture(videoFile(), SPRINT, buildDeps(src, prov));
    const legacy = motionResultToLegacy(result);
    expect(legacy.ok).toBe(true);
    expect(legacy.frames.length).toBe(result.session!.frames.length);
    const sidecar = preparePoseSidecarPayload(legacy.frames);
    expect(sidecar.ok).toBe(true);
  });

  it("returns no frames and the failure reason when capture fails", () => {
    const legacy = motionResultToLegacy({ ok: false, reason: "low_visibility", session: null, metrics: null });
    expect(legacy).toMatchObject({ ok: false, reason: "low_visibility", frames: [] });
  });

  it("selects start, peak-motion and end frames in time order", async () => {
    const src = createFakeSource({ durationMs: 3000 });
    const prov = createFakeProvider(src.currentMs);
    const result = await runMotionCapture(videoFile(), SPRINT, buildDeps(src, prov));
    const picks = selectVerificationFrames(result.session!);
    expect(picks.map((p) => p.role)).toEqual(["start", "peak_motion", "end"]);
    expect(picks[0]!.frame.timestampMs).toBeLessThan(picks[1]!.frame.timestampMs);
    expect(picks[1]!.frame.timestampMs).toBeLessThan(picks[2]!.frame.timestampMs);
    expect(picks[1]!.frame.timestampMs).toBeGreaterThanOrEqual(1000);
    expect(picks[1]!.frame.timestampMs).toBeLessThanOrEqual(1650);
  });
});
