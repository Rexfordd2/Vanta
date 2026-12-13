/**
 * Vanta V2 motion capture — shared record types.
 *
 * A `MotionCaptureSession` is the versioned, provider-agnostic record of what the
 * pose provider actually observed in an uploaded clip. It is an evidence layer:
 * nothing in this module scores a movement, and nothing here may invent a landmark.
 *
 * Coordinate systems
 * - `image_normalized`: x/y in [0, 1] of the *displayed* (rotation-applied) frame,
 *   origin top-left, y down. z is MediaPipe's relative depth (hip-centered scale),
 *   which is NOT a calibrated distance.
 * - `world_hip_centered_m`: MediaPipe world landmarks, metres, origin between hips.
 *   This is a model estimate from a single camera, not a calibrated measurement.
 */

export const MOTION_CAPTURE_SCHEMA_VERSION = "vanta.motion-capture.v2.0" as const;

export type CameraView = "frontal" | "sagittal" | "oblique" | "unknown";

/** How a frame timestamp was obtained. Only `presented_media_time` is a decoded frame time. */
export type TimestampSource =
  /** `requestVideoFrameCallback` metadata.mediaTime of the frame actually presented. */
  | "presented_media_time"
  /** The element's reported currentTime after `seeked` (browser snaps internally; exact PTS unknown). */
  | "seek_reported";

export type FrameRateSource =
  /** Median interval between distinct presented media times. */
  | "measured_presented_frames"
  /** Container/decoder did not expose frame times; capture used a nominal assumption. */
  | "assumed_nominal";

export type MissingFrameReason =
  | "seek_failed"
  | "draw_failed"
  | "inference_failed"
  | "no_pose"
  | "duplicate_presented_frame";

export interface MotionLandmark {
  x: number;
  y: number;
  z?: number;
  /** Provider's per-landmark visibility (0–1), when reported. */
  visibility?: number;
  /** Provider's per-landmark presence (0–1), when reported. */
  presence?: number;
}

export interface MotionWorldLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface MotionFrame {
  /** Index within the processed (observed) frame list, ascending by time. */
  frameIndex: number;
  /** Timestamp the planner asked for (ms). */
  requestedTimestampMs: number;
  /** Best available time of the frame that was actually analysed (ms). */
  timestampMs: number;
  timestampSource: TimestampSource;
  /** Sampling pass that produced this frame. */
  pass: "coarse" | "dense";
  /** Number of poses the provider returned, duplicates of the athlete included. */
  poseCount: number;
  /** Poses besides the athlete's that look like a separate person (see pose-selection.ts). */
  otherPeopleCount: number;
  /** "partial" when part of the body is outside the picture (see subject-framing.ts). */
  framing: "full" | "partial";
  /** Why a frame is partial: body cut off at the edge, or a skeleton collapsed far below the athlete's size. */
  partialReason?: "cut_off" | "collapsed";
  /** Body-outline landmarks placed outside the picture or not returned, on partial frames. */
  cutOffLandmarks?: string[];
  /** Image-normalized landmarks keyed by BlazePose snake_case name. Only observed points. */
  landmarks: Record<string, MotionLandmark>;
  /** World landmarks (metres, model estimate) when the provider returns them. */
  worldLandmarks?: Record<string, MotionWorldLandmark>;
  /** Mean visibility over the capture target's required landmarks (0–1). */
  trackingConfidence: number;
  /** Inference time for this frame (ms). */
  inferenceMs: number;
}

export interface MissingFrame {
  requestedTimestampMs: number;
  timestampMs: number | null;
  reason: MissingFrameReason;
  pass: "coarse" | "dense";
}

export interface ProviderDescriptor {
  id: string;
  model: string;
  modelVersion: string;
  runtimeVersion: string;
  runningMode: "IMAGE" | "VIDEO";
  delegate: "GPU" | "CPU" | "unknown";
  license: string;
  landmarkSchema: "blazepose_33";
}

export interface VideoDescriptor {
  mimeType: string | null;
  byteSize: number;
  durationMs: number;
  /** Display dimensions after the browser applies rotation metadata. */
  displayWidth: number;
  displayHeight: number;
  orientation: "portrait" | "landscape" | "square";
  /** Dimensions of the canvas frames were drawn into before inference. */
  analysisWidth: number;
  analysisHeight: number;
  sourceFrameRateHz: number;
  frameRateSource: FrameRateSource;
  /** Estimated decoded frames in the analysed span (duration × frame rate). */
  sourceFrameCountEstimate: number;
}

export interface DenseWindow {
  startMs: number;
  endMs: number;
  /** Why the planner densified this window. */
  reason: "motion_energy" | "profile_phase" | "whole_clip";
}

export interface SamplingPlanSummary {
  captureTargetId: string;
  motionClass: MotionClass;
  coarseRateHz: number;
  denseRateHz: number;
  denseWindows: DenseWindow[];
  maxProcessedFrames: number;
  deviceTier: DeviceTier;
  /** True when time or frame budget cut the plan short. */
  budgetTruncated: boolean;
}

export interface RegionCoverage {
  region: AnatomicalRegion;
  /** Fraction of processed frames where every landmark of the region met the visibility floor. */
  coverage: number;
}

export interface EquipmentTrack {
  kind: "barbell" | "dumbbell" | "ball" | "implement";
  status: "not_tracked_no_validated_detector";
}

export interface MotionCaptureSession {
  schemaVersion: typeof MOTION_CAPTURE_SCHEMA_VERSION;
  createdAt: string;
  captureTargetId: string;
  declaredView: CameraView;
  coordinateSystems: {
    landmarks: "image_normalized";
    worldLandmarks: "world_hip_centered_m" | null;
  };
  provider: ProviderDescriptor;
  video: VideoDescriptor;
  sampling: SamplingPlanSummary;
  frames: MotionFrame[];
  missingFrames: MissingFrame[];
  regionCoverage: RegionCoverage[];
  /** Equipment is never inferred from wrists/hands. */
  equipment: EquipmentTrack[];
}

export type MotionClass = "explosive" | "dynamic" | "controlled";
export type DeviceTier = "low" | "mid" | "high";

export type AnatomicalRegion =
  | "head_neck"
  | "shoulders"
  | "elbows"
  | "wrists_hands"
  | "torso"
  | "hips"
  | "knees"
  | "ankles"
  | "heels_toes";

export interface CaptureLatency {
  initializationMs: number;
  videoReadyMs: number;
  seekAndDrawMs: number;
  inferenceMs: number;
  inferenceP50Ms: number;
  inferenceP95Ms: number;
  totalMs: number;
}

export interface CaptureMemory {
  /** `performance.memory` is Chromium-only; null elsewhere. */
  available: boolean;
  jsHeapUsedBeforeBytes: number | null;
  jsHeapUsedAfterBytes: number | null;
  jsHeapUsedPeakBytes: number | null;
  /** Pixels held by the single reusable analysis canvas. */
  analysisCanvasBytes: number;
}

export interface CaptureMetrics {
  sourceFrameCountEstimate: number;
  requestedSampleCount: number;
  processedFrameCount: number;
  observedFrameCount: number;
  /** processed unique frames / analysed duration. */
  effectiveSampleRateHz: number;
  /** processed unique frames inside dense windows / dense window duration. */
  denseWindowSampleRateHz: number | null;
  /** observed frames / processed frames. */
  trackingCoverage: number;
  presentedTimestampFraction: number;
  latency: CaptureLatency;
  memory: CaptureMemory;
  failures: Record<MissingFrameReason, number>;
  /** Frames where the provider returned a second pose, split by what it looked like. */
  poseSelection: { otherPersonFrames: number; duplicatePoseFrames: number };
  /** Tracked frames with the whole body inside the picture. Only these are passed on. */
  fullBodyFrameCount: number;
}

export type MotionCaptureFailureReason =
  | "unsupported_mime"
  | "wasm_unavailable"
  | "mediapipe_init_failed"
  | "initialization_timeout"
  | "metadata_not_ready"
  | "zero_dimensions"
  | "decode_failed"
  | "clip_too_long"
  | "seek_failed"
  | "frame_draw_failed"
  | "extraction_timeout"
  | "aborted"
  /** The model ran but every inference call threw (e.g. no usable WebGL). Not a framing problem. */
  | "inference_failed"
  | "no_person"
  | "multiple_people"
  /** Tracked, but the athlete was never wholly in shot for enough frames. */
  | "subject_out_of_frame"
  | "low_visibility"
  | "insufficient_frames";

export interface MotionCaptureResult {
  ok: boolean;
  reason?: MotionCaptureFailureReason;
  /** Present whenever the clip opened, including soft quality failures (video is preserved upstream). */
  session: MotionCaptureSession | null;
  metrics: CaptureMetrics | null;
}
