/**
 * Vanta Vision for a stored rep: the private video plus the pose samples saved beside
 * it. Measurement and scoring are re-run on this device from those samples; nothing is
 * written back. Saved samples exclude frames where the body was cut off and may be
 * thinned to fit the file cap, so results can differ from the original analysis, and
 * the player says so.
 */

import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { cameraViewFromAngle } from "@/lib/motion-capture/capture-profiles";
import { MOTION_CAPTURE_SCHEMA_VERSION, type MotionCaptureSession, type MotionFrame } from "@/lib/motion-capture/types";
import { measureSession, resolveMeasurementProfile, type MeasurementRecord } from "@/lib/measurement";
import type { MeasurementProfile } from "@/lib/measurement/profile-types";
import { scoreMeasurement } from "@/lib/scoring-v2/score";
import type { V2ScoreResult } from "@/lib/scoring-v2/types";
import { visionSourceFromPoseSamples, type VisionSource, type VisionVideo } from "./source";

export const STORED_PROVENANCE =
  "Overlays use the pose samples saved with this video and were recalculated on this device. They can differ slightly from the original analysis.";

/** A measurement session built only from saved samples; nothing is added or filled in. */
export function sessionFromPoseSamples(frames: readonly LandmarkFrame[], video: VisionVideo, cameraAngle: string | null | undefined): MotionCaptureSession {
  const sorted = [...frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const motionFrames: MotionFrame[] = sorted.map((f, i) => ({
    frameIndex: i,
    requestedTimestampMs: f.timestampMs,
    timestampMs: f.timestampMs,
    timestampSource: "presented_media_time",
    pass: "dense",
    poseCount: 1,
    otherPeopleCount: 0,
    framing: "full",
    landmarks: Object.fromEntries(Object.entries(f.landmarks).map(([k, p]) => [k, { x: p.x, y: p.y, ...(p.z != null ? { z: p.z } : {}), ...(p.visibility != null ? { visibility: p.visibility } : {}) }])),
    trackingConfidence: 0,
    inferenceMs: 0,
  }));
  const session: MotionCaptureSession = {
    schemaVersion: MOTION_CAPTURE_SCHEMA_VERSION,
    createdAt: new Date(0).toISOString(),
    captureTargetId: "saved_pose_samples",
    coordinateSystems: { landmarks: "image_normalized", worldLandmarks: null },
    // The original sampling plan isn't saved with the samples.
    sampling: { captureTargetId: "saved_pose_samples", motionClass: "dynamic", coarseRateHz: 0, denseRateHz: 0, denseWindows: [], maxProcessedFrames: motionFrames.length, deviceTier: "mid", budgetTruncated: false },
    missingFrames: [],
    regionCoverage: [],
    equipment: [],
    provider: { id: "saved_pose_samples", model: "unknown", modelVersion: "unknown", runtimeVersion: "unknown", runningMode: "VIDEO", delegate: "unknown", license: "unknown", landmarkSchema: "blazepose_33" },
    video: {
      mimeType: null,
      byteSize: 0,
      durationMs: video.durationMs,
      displayWidth: video.displayWidth,
      displayHeight: video.displayHeight,
      orientation: video.displayWidth > video.displayHeight ? "landscape" : video.displayWidth < video.displayHeight ? "portrait" : "square",
      analysisWidth: video.displayWidth,
      analysisHeight: video.displayHeight,
      sourceFrameRateHz: video.sourceFrameRateHz ?? 0,
      frameRateSource: "assumed_nominal",
      sourceFrameCountEstimate: 0,
    },
    declaredView: cameraViewFromAngle(cameraAngle),
    frames: motionFrames,
  };
  return session;
}

export interface StoredVisionInput {
  frames: readonly LandmarkFrame[];
  cameraAngle?: string | null;
  challengeId?: string | null;
  arenaGame?: string | null;
  /** The Arena option, which decides the profile before the challenge id does. */
  arenaOption?: string | null;
  movementId?: string | null;
  /** Beat times on the video's clock, read from the clip's own sound. */
  beats?: { timestampsMs: number[]; clock: "video"; source: string } | null;
  /** Measure rhythm on profiles that don't list it (Beat Drop). */
  rhythm?: boolean;
}

/**
 * Profile for a stored clip. An Arena game with an option resolves by the game first,
 * because Arena attempts carry the challenge id of the closest Arcade drill, which can
 * be a different movement (Perfect Rep landing is stored with a deceleration drill id).
 */
export function storedVisionProfile(input: Omit<StoredVisionInput, "frames">): MeasurementProfile | null {
  if (input.arenaGame && input.arenaGame !== "just-lift") {
    const byArena = resolveMeasurementProfile({ arenaGame: input.arenaGame, arenaOption: input.arenaOption ?? null });
    if (byArena) return byArena;
  }
  return resolveMeasurementProfile({ challengeId: input.challengeId ?? null, arenaGame: input.arenaGame ?? null, arenaOption: input.arenaOption ?? null, movementId: input.movementId ?? null }) ?? null;
}

export interface StoredVision {
  source: VisionSource;
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
  profile: MeasurementProfile | null;
}

/** Builds everything the player needs once the video element knows its size and length. */
export function buildStoredVision(input: StoredVisionInput, video: VisionVideo): StoredVision {
  const source = visionSourceFromPoseSamples(input.frames, video);
  const profile = storedVisionProfile(input);
  if (!profile || source.frames.length === 0) return { source, record: null, score: null, profile };
  try {
    const record = measureSession(sessionFromPoseSamples(input.frames, video, input.cameraAngle), profile, {
      ...(input.beats ? { beats: input.beats } : {}),
      ...(input.rhythm ? { rhythm: true } : {}),
    });
    let score: V2ScoreResult | null = null;
    try {
      score = scoreMeasurement(record);
    } catch {
      score = null;
    }
    return { source, record, score, profile };
  } catch {
    return { source, record: null, score: null, profile };
  }
}
