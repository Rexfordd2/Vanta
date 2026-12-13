/**
 * Vanta V2 motion capture engine.
 *
 *   probe frame rate → coarse scan → motion windows → dense pass → session record
 *
 * Guarantees
 * - One provider init and one sequential inference loop per capture; a single reusable
 *   analysis canvas; no queues.
 * - Never invents landmarks: frames without a detected pose are recorded as missing,
 *   never interpolated.
 * - Time budget is enforced per frame. When it runs out the engine stops sampling,
 *   keeps what it observed and marks the plan `budgetTruncated`.
 * - Every resource it opened (video element, object URL, canvas) is released in `finally`.
 * - Scoring is untouched: this produces evidence only.
 */

import { selectPrimaryPose } from "@/lib/motion-capture/pose-selection";
import { assessSubjectFraming, markCollapsedPoses } from "@/lib/motion-capture/subject-framing";
import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";
import {
  POSE_INIT_TIMEOUT_MS,
  POSE_VIDEO_READY_TIMEOUT_MS,
  withStageTimeout,
} from "@/lib/capture/pose-stage-budgets";
import { assessClipDuration, assessPoseFrames } from "@/lib/capture/pose-quality-gates";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import { resolveVideoMimeType } from "@/lib/uploads/upload-validation";
import { computeRegionCoverage, landmarksForRegions, meanVisibility } from "@/lib/motion-capture/anatomy";
import {
  cameraViewFromAngle,
  resolveCaptureProfile,
  type CaptureProfile,
} from "@/lib/motion-capture/capture-profiles";
import {
  analysisDimensions,
  resolveProcessingBudget,
  type ProcessingBudget,
} from "@/lib/motion-capture/device-capability";
import {
  estimateFrameRateFromPresentedTimes,
  type FrameRateEstimate,
} from "@/lib/motion-capture/frame-rate";
import type { FrameSource } from "@/lib/motion-capture/frame-source";
import { findMotionWindows, scanMotion } from "@/lib/motion-capture/motion-energy";
import type { PoseProvider } from "@/lib/motion-capture/provider";
import {
  frameCount,
  planCoarsePass,
  planDensePass,
  type PlannedSample,
} from "@/lib/motion-capture/sampling-planner";
import {
  MOTION_CAPTURE_SCHEMA_VERSION,
  type CaptureMetrics,
  type DenseWindow,
  type MissingFrame,
  type MissingFrameReason,
  type MotionCaptureFailureReason,
  type MotionCaptureResult,
  type MotionCaptureSession,
  type MotionFrame,
  type MotionLandmark,
  type MotionWorldLandmark,
} from "@/lib/motion-capture/types";

export interface AnalysisSurface {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  canvas: HTMLCanvasElement | OffscreenCanvas;
  release(): void;
}

export interface MotionCaptureDependencies {
  provider: PoseProvider;
  openFrameSource: (file: Blob, opts: { signal?: AbortSignal; readyTimeoutMs: number }) => Promise<FrameSource>;
  createSurface: (width: number, height: number) => AnalysisSurface | null;
  now?: () => number;
  readHeapBytes?: () => number | null;
}

export interface MotionCaptureOptions {
  movementId?: string | null;
  exerciseType?: string | null;
  cameraAngle?: string | null;
  signal?: AbortSignal;
  budget?: Partial<ProcessingBudget>;
  /** Called after every processed frame (progress UI / diagnostics). Must be cheap. */
  onProgress?: (p: { processed: number; planned: number; pass: "coarse" | "dense" }) => void;
}

const MIN_PROBE_INTERVALS = 2;
const PROBE_STEP_MS = 7;
const PROBE_MAX_SEEKS = 36;

const SPEED_FLOOR_BY_CLASS: Record<CaptureProfile["motionClass"], number> = {
  explosive: 0.6,
  dynamic: 0.4,
  controlled: 0.15,
};

function emptyFailureCounts(): Record<MissingFrameReason, number> {
  return {
    seek_failed: 0,
    draw_failed: 0,
    inference_failed: 0,
    no_pose: 0,
    duplicate_presented_frame: 0,
  };
}

function toRecord<T>(points: readonly T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (let i = 0; i < points.length && i < BLAZEPOSE_LANDMARK_KEYS.length; i++) {
    out[BLAZEPOSE_LANDMARK_KEYS[i]!] = points[i]!;
  }
  return out;
}

function percentile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]!;
}

function isAbort(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && /abort/i.test(error.message))
  );
}

function fail(reason: MotionCaptureFailureReason): MotionCaptureResult {
  return { ok: false, reason, session: null, metrics: null };
}

export async function runMotionCapture(
  file: File | Blob,
  options: MotionCaptureOptions,
  deps: MotionCaptureDependencies
): Promise<MotionCaptureResult> {
  const now = deps.now ?? (() => performance.now());
  const signal = options.signal;
  const mime = file instanceof File ? resolveVideoMimeType(file) : file.type || null;
  if (file instanceof File && !mime) return fail("unsupported_mime");

  const profile = resolveCaptureProfile({
    movementId: options.movementId,
    exerciseType: options.exerciseType,
  });
  const budget = resolveProcessingBudget(undefined, options.budget);
  const view = cameraViewFromAngle(options.cameraAngle);
  const requiredNames = landmarksForRegions(
    profile.requiredRegions.length > 0 ? profile.requiredRegions : ["torso", "hips", "knees", "ankles"]
  );

  const heapBefore = deps.readHeapBytes?.() ?? null;
  let heapPeak = heapBefore;
  const sampleHeap = () => {
    const h = deps.readHeapBytes?.() ?? null;
    if (h != null && (heapPeak == null || h > heapPeak)) heapPeak = h;
  };

  const wallStart = now();

  // ── Provider init (own budget) ───────────────────────────────────────────
  const initStart = now();
  try {
    const init = await withStageTimeout(
      deps.provider.init(signal),
      POSE_INIT_TIMEOUT_MS,
      "Pose initialization timed out.",
      signal
    );
    if (!init.ok) return fail(init.reason === "aborted" ? "aborted" : init.reason);
  } catch (error) {
    if (isAbort(error)) return fail("aborted");
    return fail(/timed out/i.test(String(error)) ? "initialization_timeout" : "mediapipe_init_failed");
  }
  const initializationMs = now() - initStart;

  let source: FrameSource | null = null;
  let surface: AnalysisSurface | null = null;
  try {
    // ── Video readiness ────────────────────────────────────────────────────
    const readyStart = now();
    try {
      source = await deps.openFrameSource(file, { signal, readyTimeoutMs: POSE_VIDEO_READY_TIMEOUT_MS });
    } catch (error) {
      if (isAbort(error)) return fail("aborted");
      return fail("metadata_not_ready");
    }
    const videoReadyMs = now() - readyStart;
    if (source.displayWidth <= 0 || source.displayHeight <= 0) return fail("zero_dimensions");
    if (!Number.isFinite(source.durationMs) || source.durationMs <= 0) return fail("decode_failed");
    const tooLong = assessClipDuration(source.durationMs / 1000);
    if (tooLong) return fail("clip_too_long");
    const durationMs = source.durationMs;

    const dims = analysisDimensions(source.displayWidth, source.displayHeight, budget.maxAnalysisDimension);
    surface = deps.createSurface(dims.width, dims.height);
    if (!surface) return fail("zero_dimensions");
    const aspectRatio = source.displayWidth / source.displayHeight;

    const loopStart = now();
    const deadline = loopStart + budget.loopBudgetMs * 0.9;
    let seekAndDrawMs = 0;
    let inferenceMs = 0;
    const inferenceTimes: number[] = [];

    // ── Frame-rate probe ──────────────────────────────────────────────────
    let rate: FrameRateEstimate = estimateFrameRateFromPresentedTimes([]);
    if (source.presentedTimesAvailable) {
      const probeStart = Math.min(durationMs * 0.25, 500);
      const presented: number[] = [];
      for (let i = 0; i < PROBE_MAX_SEEKS; i++) {
        const t = probeStart + i * PROBE_STEP_MS;
        if (t >= durationMs) break;
        const s0 = now();
        try {
          const r = await source.seek(t, signal);
          if (r.source === "presented_media_time") presented.push(r.presentedMs);
        } catch (error) {
          if (isAbort(error)) return fail("aborted");
          break;
        }
        seekAndDrawMs += now() - s0;
        const est = estimateFrameRateFromPresentedTimes(presented, MIN_PROBE_INTERVALS + 1);
        if (est.source === "measured_presented_frames") break;
        if (!source.presentedTimesAvailable) break;
      }
      rate = estimateFrameRateFromPresentedTimes(presented, MIN_PROBE_INTERVALS);
    }
    const fps = rate.rateHz;

    // ── Sampling loop ─────────────────────────────────────────────────────
    const frames: MotionFrame[] = [];
    const missing: MissingFrame[] = [];
    const failures = emptyFailureCounts();
    const seenPresented = new Set<number>();
    let processed = 0;
    let requested = 0;
    let multiPersonHits = 0;
    let duplicatePoseFrames = 0;
    let budgetTruncated = false;
    let consecutiveSeekFailures = 0;

    const processSamples = async (
      samples: readonly PlannedSample[],
      pass: "coarse" | "dense"
    ): Promise<void> => {
      for (const sample of samples) {
        if (signal?.aborted) throw new DOMException("Motion capture aborted.", "AbortError");
        if (now() > deadline || processed >= budget.maxProcessedFrames) {
          budgetTruncated = true;
          return;
        }
        requested += 1;
        const t0 = now();
        let presentedMs: number;
        let tsSource: MotionFrame["timestampSource"];
        try {
          const r = await source!.seek(sample.timestampMs, signal);
          presentedMs = r.presentedMs;
          tsSource = r.source;
          consecutiveSeekFailures = 0;
        } catch (error) {
          if (isAbort(error)) throw error;
          failures.seek_failed += 1;
          consecutiveSeekFailures += 1;
          missing.push({ requestedTimestampMs: sample.timestampMs, timestampMs: null, reason: "seek_failed", pass });
          if (consecutiveSeekFailures >= 5) return;
          continue;
        }
        const presentedKey = Math.round(presentedMs * 10);
        if (tsSource === "presented_media_time" && seenPresented.has(presentedKey)) {
          failures.duplicate_presented_frame += 1;
          missing.push({
            requestedTimestampMs: sample.timestampMs,
            timestampMs: presentedMs,
            reason: "duplicate_presented_frame",
            pass,
          });
          seekAndDrawMs += now() - t0;
          continue;
        }
        try {
          source!.draw(surface!.ctx, dims.width, dims.height);
        } catch {
          failures.draw_failed += 1;
          missing.push({ requestedTimestampMs: sample.timestampMs, timestampMs: presentedMs, reason: "draw_failed", pass });
          seekAndDrawMs += now() - t0;
          continue;
        }
        seekAndDrawMs += now() - t0;
        if (tsSource === "presented_media_time") seenPresented.add(presentedKey);
        processed += 1;

        const i0 = now();
        let detection;
        try {
          detection = deps.provider.detect(surface!.canvas, presentedMs);
        } catch {
          const dt = now() - i0;
          inferenceMs += dt;
          inferenceTimes.push(dt);
          failures.inference_failed += 1;
          missing.push({ requestedTimestampMs: sample.timestampMs, timestampMs: presentedMs, reason: "inference_failed", pass });
          continue;
        }
        const dt = now() - i0;
        inferenceMs += dt;
        inferenceTimes.push(dt);

        const selection = selectPrimaryPose(detection.poses);
        if (selection.otherPeople > 0) multiPersonHits += 1;
        if (selection.duplicates > 0) duplicatePoseFrames += 1;
        const pose = selection.primaryIndex >= 0 ? detection.poses[selection.primaryIndex] : undefined;
        if (!pose || pose.landmarks.length === 0) {
          failures.no_pose += 1;
          missing.push({ requestedTimestampMs: sample.timestampMs, timestampMs: presentedMs, reason: "no_pose", pass });
        } else {
          const landmarks = toRecord<MotionLandmark>(pose.landmarks);
          const framing = assessSubjectFraming(landmarks);
          const worldLandmarks = pose.worldLandmarks?.length
            ? toRecord<MotionWorldLandmark>(pose.worldLandmarks)
            : undefined;
          frames.push({
            frameIndex: -1,
            requestedTimestampMs: sample.timestampMs,
            timestampMs: presentedMs,
            timestampSource: tsSource,
            pass,
            poseCount: detection.poses.length,
            otherPeopleCount: selection.otherPeople,
            framing: framing.framing,
            ...(framing.framing === "partial"
              ? { partialReason: "cut_off" as const, cutOffLandmarks: [...framing.outside, ...framing.absent] }
              : {}),
            landmarks,
            ...(worldLandmarks ? { worldLandmarks } : {}),
            trackingConfidence: meanVisibility(landmarks, requiredNames),
            inferenceMs: dt,
          });
        }
        if (processed % 16 === 0) sampleHeap();
        options.onProgress?.({ processed, planned: samples.length, pass });
      }
    };

    const coarse = planCoarsePass(durationMs, fps, profile, budget.maxProcessedFrames);
    await processSamples(coarse.samples, "coarse");
    const coarseObserved = frames.filter((f) => f.pass === "coarse");
    // Frames with the athlete half out of shot carry misplaced limbs; they would read as
    // bursts of motion, so windows are found from whole-body frames when there are enough.
    markCollapsedPoses(coarseObserved, aspectRatio);
    const coarseFull = coarseObserved.filter((f) => f.framing === "full");
    const coarseFramesObserved = coarseFull.length >= 2 ? coarseFull : coarseObserved;

    let windows: DenseWindow[] = [];
    let densePlanRate = 0;
    if (!budgetTruncated && coarseFramesObserved.length >= 2) {
      windows = findMotionWindows(scanMotion(coarseFramesObserved, aspectRatio), durationMs, {
        absoluteFloor: SPEED_FLOOR_BY_CLASS[profile.motionClass],
      });
      if (windows.length === 0) {
        windows = [{ startMs: 0, endMs: durationMs, reason: "whole_clip" }];
      }
      const sampled = new Set(coarse.samples.map((s) => s.frameNumber));
      const dense = planDensePass(
        windows,
        durationMs,
        fps,
        profile,
        budget.maxProcessedFrames - processed,
        sampled
      );
      densePlanRate = dense.rateHz;
      await processSamples(dense.samples, "dense");
    }

    sampleHeap();
    frames.sort((a, b) => a.timestampMs - b.timestampMs);
    frames.forEach((f, i) => {
      f.frameIndex = i;
    });
    missing.sort((a, b) => a.requestedTimestampMs - b.requestedTimestampMs);

    const totalMs = now() - wallStart;
    const durationSec = durationMs / 1000;
    const processedInWindows = (() => {
      if (windows.length === 0 || windows[0]!.reason === "whole_clip") return null;
      const inWin = (t: number) => windows.some((w) => t >= w.startMs && t <= w.endMs);
      const n =
        frames.filter((f) => inWin(f.timestampMs)).length +
        missing.filter((m) => (m.reason === "no_pose" || m.reason === "inference_failed") && m.timestampMs != null && inWin(m.timestampMs)).length;
      const span = windows.reduce((acc, w) => acc + (w.endMs - w.startMs), 0) / 1000;
      return span > 0 ? n / span : null;
    })();

    // Size check against the clip's own whole-body frames (needs every pass done).
    markCollapsedPoses(frames, aspectRatio);

    const metrics: CaptureMetrics = {
      sourceFrameCountEstimate: frameCount(durationMs, fps),
      requestedSampleCount: requested,
      processedFrameCount: processed,
      observedFrameCount: frames.length,
      effectiveSampleRateHz: durationSec > 0 ? processed / durationSec : 0,
      denseWindowSampleRateHz: processedInWindows,
      trackingCoverage: processed > 0 ? frames.length / processed : 0,
      presentedTimestampFraction:
        frames.length > 0
          ? frames.filter((f) => f.timestampSource === "presented_media_time").length / frames.length
          : 0,
      latency: {
        initializationMs,
        videoReadyMs,
        seekAndDrawMs,
        inferenceMs,
        inferenceP50Ms: percentile(inferenceTimes, 0.5),
        inferenceP95Ms: percentile(inferenceTimes, 0.95),
        totalMs,
      },
      memory: {
        available: heapBefore != null,
        jsHeapUsedBeforeBytes: heapBefore,
        jsHeapUsedAfterBytes: deps.readHeapBytes?.() ?? null,
        jsHeapUsedPeakBytes: heapPeak,
        analysisCanvasBytes: dims.width * dims.height * 4,
      },
      failures,
      poseSelection: { otherPersonFrames: multiPersonHits, duplicatePoseFrames },
      fullBodyFrameCount: frames.filter((f) => f.framing === "full").length,
    };

    const session: MotionCaptureSession = {
      schemaVersion: MOTION_CAPTURE_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      captureTargetId: profile.id,
      declaredView: view,
      coordinateSystems: {
        landmarks: "image_normalized",
        worldLandmarks: frames.some((f) => f.worldLandmarks) ? "world_hip_centered_m" : null,
      },
      provider: deps.provider.descriptor(),
      video: {
        mimeType: mime,
        byteSize: file.size,
        durationMs,
        displayWidth: source.displayWidth,
        displayHeight: source.displayHeight,
        orientation:
          source.displayWidth === source.displayHeight
            ? "square"
            : source.displayHeight > source.displayWidth
              ? "portrait"
              : "landscape",
        analysisWidth: dims.width,
        analysisHeight: dims.height,
        sourceFrameRateHz: fps,
        frameRateSource: rate.source,
        sourceFrameCountEstimate: frameCount(durationMs, fps),
      },
      sampling: {
        captureTargetId: profile.id,
        motionClass: profile.motionClass,
        coarseRateHz: coarse.rateHz,
        denseRateHz: densePlanRate,
        denseWindows: windows,
        maxProcessedFrames: budget.maxProcessedFrames,
        deviceTier: budget.tier,
        budgetTruncated,
      },
      frames,
      missingFrames: missing,
      regionCoverage: computeRegionCoverage(frames, processed),
      equipment: [
        { kind: "barbell", status: "not_tracked_no_validated_detector" },
        { kind: "dumbbell", status: "not_tracked_no_validated_detector" },
        { kind: "ball", status: "not_tracked_no_validated_detector" },
      ],
    };

    if (processed === 0) {
      if (failures.seek_failed > 0) return { ok: false, reason: "seek_failed", session, metrics };
      if (failures.draw_failed > 0) return { ok: false, reason: "frame_draw_failed", session, metrics };
      return { ok: false, reason: "extraction_timeout", session, metrics };
    }
    // Every inference threw: the pipeline is broken on this device, so don't tell the
    // athlete that nobody was in frame.
    if (frames.length === 0 && failures.inference_failed > 0 && failures.inference_failed >= processed / 2) {
      return { ok: false, reason: "inference_failed", session, metrics };
    }

    const fullFrames = frames.filter((f) => f.framing === "full");
    if (frames.length >= MIN_FRAMES_REQUIRED && fullFrames.length < MIN_FRAMES_REQUIRED) {
      return { ok: false, reason: "subject_out_of_frame", session, metrics };
    }
    const quality = assessPoseFrames(
      fullFrames.map((f) => ({ frameIndex: f.frameIndex, timestampMs: f.timestampMs, landmarks: f.landmarks })),
      { sampleAttempts: processed, multiPersonHits, cameraAngle: options.cameraAngle ?? undefined }
    );
    if (!quality.ok) {
      const soft: MotionCaptureFailureReason[] = [
        "no_person",
        "multiple_people",
        "low_visibility",
        "insufficient_frames",
      ];
      const reason = soft.includes(quality.reason as MotionCaptureFailureReason)
        ? (quality.reason as MotionCaptureFailureReason)
        : "insufficient_frames";
      return { ok: false, reason, session, metrics };
    }
    return { ok: true, session, metrics };
  } catch (error) {
    if (isAbort(error)) return fail("aborted");
    return fail("decode_failed");
  } finally {
    surface?.release();
    source?.close();
    deps.provider.release();
  }
}
