/**
 * Drop-in for `extractClientPoseFromVideoFile` when the V2 flag is on: runs the V2
 * engine and returns the V1 `ClientPoseExtractionResult` shape, so the grade flow's
 * sidecar upload, failure routing and review rules stay exactly as they are.
 */

import type { ClientPoseExtractionResult } from "@/lib/capture/extract-client-pose-frames";
import type { PoseQualityFailureReason } from "@/lib/capture/pose-quality-gates";
import { emitAnalysisMetric } from "@/lib/analysis/analysis-metrics";
import { createBrowserMotionCaptureDeps } from "@/lib/motion-capture/browser-deps";
import {
  runMotionCapture,
  type MotionCaptureDependencies,
} from "@/lib/motion-capture/capture-engine";
import { toLegacyLandmarkFrames } from "@/lib/motion-capture/legacy-adapter";
import type { MotionCaptureResult } from "@/lib/motion-capture/types";
import { measureSession, resolveMeasurementProfile, type MeasurementRecord } from "@/lib/measurement";

export interface V2ExtractOptions {
  cameraAngle?: string;
  movementId?: string;
  exerciseType?: string;
  signal?: AbortSignal;
  /** Receives the full V2 record (dev diagnostics). Never persisted by this bridge. */
  onSession?: (result: MotionCaptureResult) => void;
  /**
   * Phase 2 measurement (dev only, behind the same flag). Computed from the capture,
   * handed to `onRecord`, and never persisted or used for scoring by this bridge.
   */
  measurement?: {
    challengeId?: string | null;
    arenaGame?: string | null;
    arenaOption?: string | null;
    onRecord?: (record: MeasurementRecord) => void;
  };
}

/** Runs the measurement engine on a successful capture; a failure here never affects capture. */
export function measureCapture(
  result: MotionCaptureResult,
  ctx: { challengeId?: string | null; arenaGame?: string | null; arenaOption?: string | null; movementId?: string | null }
): MeasurementRecord | null {
  if (!result.ok || !result.session) return null;
  const profile = resolveMeasurementProfile(ctx);
  if (!profile) return null;
  try {
    return measureSession(result.session, profile);
  } catch {
    return null;
  }
}

/** V1 has no reason for a model that loads but cannot infer; report it as a model failure, not framing. */
function legacyReason(reason: MotionCaptureResult["reason"]): PoseQualityFailureReason {
  if (reason === "inference_failed") return "mediapipe_init_failed";
  // V1's guidance for insufficient_frames already asks the athlete to keep the whole body in frame.
  if (reason === "subject_out_of_frame") return "insufficient_frames";
  return (reason ?? "decode_failed") as PoseQualityFailureReason;
}

export function motionResultToLegacy(result: MotionCaptureResult): ClientPoseExtractionResult {
  const m = result.metrics;
  const s = result.session;
  const frames = result.ok && s ? toLegacyLandmarkFrames(s) : [];
  const observed = m?.observedFrameCount ?? 0;
  return {
    frames,
    ok: result.ok && frames.length > 0,
    ...(result.ok ? {} : { reason: legacyReason(result.reason) }),
    frameCount: result.ok ? frames.length : observed,
    usableFrameCount: result.ok ? frames.length : observed,
    durationMs: Math.round(s?.video.durationMs ?? 0),
    sampleAttempts: m?.requestedSampleCount ?? 0,
    multiPersonHits: m?.poseSelection.otherPersonFrames ?? 0,
    videoWidth: s?.video.displayWidth ?? 0,
    videoHeight: s?.video.displayHeight ?? 0,
    successfulSeekCount: m ? m.requestedSampleCount - m.failures.seek_failed : 0,
    successfulFrameDrawCount: m?.processedFrameCount ?? 0,
    inferenceCallCount: m?.processedFrameCount ?? 0,
    landmarkFrameCount: observed,
    initialSampleCount: s ? s.frames.filter((f) => f.pass === "coarse").length : 0,
    refinementSampleCount: s ? s.frames.filter((f) => f.pass === "dense").length : 0,
    initializationMs: Math.round(m?.latency.initializationMs ?? 0),
    extractionMs: Math.round((m?.latency.totalMs ?? 0) - (m?.latency.initializationMs ?? 0)),
  };
}

export async function extractPoseWithV2Engine(
  file: File,
  options: V2ExtractOptions = {},
  deps: MotionCaptureDependencies = createBrowserMotionCaptureDeps()
): Promise<ClientPoseExtractionResult> {
  const result = await runMotionCapture(
    file,
    {
      movementId: options.movementId,
      exerciseType: options.exerciseType,
      cameraAngle: options.cameraAngle,
      signal: options.signal,
    },
    deps
  );
  options.onSession?.(result);
  if (options.measurement?.onRecord) {
    const record = measureCapture(result, { ...options.measurement, movementId: options.movementId });
    if (record) options.measurement.onRecord(record);
  }
  const legacy = motionResultToLegacy(result);
  if (legacy.ok) {
    emitAnalysisMetric({
      name: "pose_extraction_completed",
      props: {
        frameCount: legacy.frames.length,
        durationMs: legacy.durationMs,
        sampleCount: legacy.sampleAttempts,
      },
    });
  } else {
    emitAnalysisMetric({
      name: "pose_extraction_failed",
      props: { reason: legacy.reason ?? "decode_failed", frameCount: legacy.frameCount, durationMs: legacy.durationMs },
    });
  }
  return legacy;
}
