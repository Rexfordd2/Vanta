import type { CaptureReadinessSnapshot } from "@/lib/capture/capture-readiness";
import type { JointMapPoseSnapshot } from "@/lib/capture/capture-joint-map";
import {
  computeCaptureQualityScore,
  type CaptureQualityScoreResult,
} from "@/lib/capture/capture-quality-score";
import type { CaptureMetronomeSoundMode } from "@/lib/capture/capture-metronome";
import { captureMovementTokenForExerciseType } from "@/lib/game/challenge-movement-map";
import {
  challengeTagSegmentForChallenge,
  resolveTrainingGameChallenge,
} from "@/lib/game/training-game-config";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import {
  CaptureSessionManifestSchema,
  DEFAULT_MINIMUM_CONFIDENCE_THRESHOLD,
  type CaptureEntryPoint,
  type CaptureResultDestination,
  type CaptureSessionManifest,
  type CaptureSource,
  type SerializableJointMapSnapshot,
  type SerializableReadinessSnapshot,
} from "@/types/capture-session-manifest";

export interface GameCaptureContext {
  gameModeId: string;
  challengeId: string;
  attemptId: string;
  arenaGame?: string;
}

export interface CreateCaptureManifestInput {
  source: CaptureSource;
  movementId: MovementId;
  movementName?: string;
  exerciseType?: string;
  captureMovementToken?: string;
  cameraAngle: AnalysisCameraAngle;
  gameContext?: GameCaptureContext | null;
  athleteId?: string;
  captureSessionId?: string;
  rhythmEnabled?: boolean;
  targetBpm?: number | null;
  soundMode?: CaptureMetronomeSoundMode;
  metronomeEnabled?: boolean;
}

function newSessionId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function detectDeviceType(): string {
  if (typeof navigator === "undefined") return "unknown";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Mobile/i.test(ua)) return "mobile";
  return "desktop";
}

function detectBrowser(): string {
  if (typeof navigator === "undefined") return "unknown";
  const ua = navigator.userAgent;
  if (/Chrome/i.test(ua) && !/Edg/i.test(ua)) return "chrome";
  if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) return "safari";
  if (/Firefox/i.test(ua)) return "firefox";
  if (/Edg/i.test(ua)) return "edge";
  return "other";
}

function detectOrientation(): string {
  if (typeof window === "undefined") return "unknown";
  if (window.screen?.orientation?.type) return window.screen.orientation.type;
  return window.innerWidth > window.innerHeight ? "landscape" : "portrait";
}

export function deriveEntryPoint(
  gameContext?: GameCaptureContext | null
): CaptureEntryPoint {
  return gameContext ? "game_mode" : "grade";
}

export function deriveResultDestination(
  attemptId?: string | null
): CaptureResultDestination {
  return attemptId ? "game_result" : "grade_result";
}

function movementTagSegment(movementId: MovementId): string {
  return movementId
    .replace(/-/g, "")
    .slice(0, 12)
    .toUpperCase();
}

function angleTagSegment(angle: AnalysisCameraAngle): string {
  if (angle === "front" || angle === "front_45") return "FRONT";
  if (angle === "side" || angle === "three_quarter") return "SIDE";
  if (angle === "rear" || angle === "rear_45") return "REAR";
  return "UNKNOWN";
}

function entryPointTagSegment(
  entryPoint: CaptureEntryPoint,
  gameModeId?: string
): string {
  if (entryPoint === "grade") return "GRADE";
  if (gameModeId === "just-lift") return "JUSTLIFT";
  if (gameModeId === "apocalyptic-training") return "APOC";
  if (gameModeId === "athletic-trials") return "TRIALS";
  return "GAMEMODE";
}

function challengeTagSegment(challengeId?: string, movementId?: MovementId): string {
  const fromConfig = challengeTagSegmentForChallenge(challengeId);
  if (fromConfig) return fromConfig;
  return movementId ? movementTagSegment(movementId) : "MOVEMENT";
}

function resolveCaptureMovementToken(
  manifest: Pick<
    CaptureSessionManifest,
    "captureMovementToken" | "exerciseType" | "challengeId" | "movementId"
  >
): string {
  if (manifest.captureMovementToken?.trim()) {
    return manifest.captureMovementToken.trim().slice(0, 12).toUpperCase();
  }
  if (manifest.exerciseType?.trim()) {
    return captureMovementTokenForExerciseType(manifest.exerciseType);
  }
  const challenge = resolveTrainingGameChallenge(manifest.challengeId ?? "");
  if (challenge) {
    return captureMovementTokenForExerciseType(challenge.exerciseType);
  }
  return movementTagSegment(manifest.movementId);
}

export function generateCaptureTag(manifest: Pick<
  CaptureSessionManifest,
  | "captureSessionId"
  | "entryPoint"
  | "gameModeId"
  | "challengeId"
  | "movementId"
  | "exerciseType"
  | "captureMovementToken"
  | "cameraAngle"
  | "targetBpm"
>): string {
  const entry = entryPointTagSegment(manifest.entryPoint, manifest.gameModeId);
  const mode = manifest.gameModeId
    ? challengeTagSegment(manifest.challengeId, manifest.movementId)
    : movementTagSegment(manifest.movementId);
  const movement = resolveCaptureMovementToken(manifest);
  const angle = angleTagSegment(manifest.cameraAngle as AnalysisCameraAngle);
  const bpm =
    manifest.targetBpm != null && Number.isFinite(manifest.targetBpm)
      ? `${Math.round(manifest.targetBpm)}BPM`
      : "NA";
  const shortId = manifest.captureSessionId.replace(/-/g, "").slice(0, 4).toLowerCase();
  return `VANTA-${entry}-${mode}-${movement}-${angle}-${bpm}-${shortId}`;
}

function trimReadinessSnapshot(
  snapshot: CaptureReadinessSnapshot | null | undefined
): SerializableReadinessSnapshot | undefined {
  if (!snapshot) return undefined;
  return {
    indicators: snapshot.indicators.map((i) => ({
      id: i.id,
      label: i.label,
      status: i.status,
      helperText: i.helperText,
    })),
    overall: snapshot.overall,
    poorReasons: snapshot.poorReasons,
    isExtremelyBad: snapshot.isExtremelyBad,
  };
}

function trimJointMapSnapshot(
  snapshot: JointMapPoseSnapshot | null | undefined
): SerializableJointMapSnapshot | undefined {
  if (!snapshot) return undefined;
  return {
    quality: snapshot.quality,
    visibleJointCount: snapshot.visibleJointCount,
    fullBodyVisible: snapshot.fullBodyVisible,
    headTorsoHipsVisible: snapshot.headTorsoHipsVisible,
    anklesVisible: snapshot.anklesVisible,
    centered: snapshot.centered,
    tooClose: snapshot.tooClose,
    helperText: snapshot.helperText,
  };
}

function indicatorStatus(
  snapshot: CaptureReadinessSnapshot | null | undefined,
  id: string
) {
  return snapshot?.indicators.find((i) => i.id === id)?.status;
}

export function createCaptureSessionManifest(
  input: CreateCaptureManifestInput
): CaptureSessionManifest {
  const captureSessionId = input.captureSessionId ?? newSessionId();
  const entryPoint = deriveEntryPoint(input.gameContext);
  const attemptId = input.gameContext?.attemptId;
  const resultDestination = deriveResultDestination(attemptId);
  const rhythmEnabled = Boolean(
    input.rhythmEnabled ?? input.targetBpm != null
  );

  const base: CaptureSessionManifest = {
    captureSessionId,
    athleteId: input.athleteId,
    createdAt: new Date().toISOString(),
    source: input.source,
    entryPoint,
    gameModeId: input.gameContext?.gameModeId,
    challengeId: input.gameContext?.challengeId,
    attemptId,
    movementId: input.movementId,
    movementName: input.movementName,
    exerciseType: input.exerciseType,
    captureMovementToken: input.captureMovementToken,
    resultDestination,
    cameraAngle: input.cameraAngle,
    deviceType: detectDeviceType(),
    browser: detectBrowser(),
    orientation: detectOrientation(),
    warnings: [],
    rhythmEnabled,
    targetBpm: input.targetBpm ?? undefined,
    soundMode: input.soundMode,
    metronomeEnabled: input.metronomeEnabled,
    requiredSignals: ["pose", "form"],
    minimumConfidenceThreshold: DEFAULT_MINIMUM_CONFIDENCE_THRESHOLD,
    allowLowConfidenceResult: entryPoint === "grade",
    lowConfidenceFallbackMode: "hide_scores",
    captureTag: "",
  };

  base.captureTag = generateCaptureTag(base);
  return base;
}

export function buildUploadCaptureManifest(
  input: CreateCaptureManifestInput & {
    file: File;
    readinessSnapshot?: CaptureReadinessSnapshot | null;
    jointMapSnapshot?: JointMapPoseSnapshot | null;
  }
): CaptureSessionManifest {
  const ext = input.file.name.includes(".")
    ? input.file.name.split(".").pop()?.toLowerCase()
    : undefined;

  let manifest = createCaptureSessionManifest(input);
  manifest = mergeCaptureManifest(manifest, {
    mimeType: input.file.type || undefined,
    fileExtension: ext,
    durationMs: undefined,
  });

  const quality = computeCaptureQualityScore({
    readinessSnapshot: input.readinessSnapshot,
    jointMapSnapshot: input.jointMapSnapshot,
    cameraAngle: input.cameraAngle,
    durationMs: null,
  });

  return applyQualityToManifest(manifest, quality, {
    readinessSnapshot: input.readinessSnapshot,
    jointMapSnapshot: input.jointMapSnapshot,
  });
}

export function mergeCaptureManifest(
  manifest: CaptureSessionManifest,
  patch: Partial<CaptureSessionManifest>
): CaptureSessionManifest {
  const merged = { ...manifest, ...patch, warnings: patch.warnings ?? manifest.warnings };
  merged.captureTag = generateCaptureTag(merged);
  return merged;
}

export function applyQualityToManifest(
  manifest: CaptureSessionManifest,
  quality: CaptureQualityScoreResult,
  snapshots?: {
    readinessSnapshot?: CaptureReadinessSnapshot | null;
    jointMapSnapshot?: JointMapPoseSnapshot | null;
  }
): CaptureSessionManifest {
  const readiness = snapshots?.readinessSnapshot;
  const jointMap = snapshots?.jointMapSnapshot;

  return mergeCaptureManifest(manifest, {
    captureQualityScore: quality.score,
    warnings: [...new Set([...manifest.warnings, ...quality.warnings])],
    readinessSnapshot: trimReadinessSnapshot(readiness),
    jointMapSnapshot: trimJointMapSnapshot(jointMap),
    lightingStatus: indicatorStatus(readiness, "lighting"),
    bodyVisibilityStatus: indicatorStatus(readiness, "full_body"),
    cameraStabilityStatus: indicatorStatus(readiness, "stable"),
    distanceStatus: indicatorStatus(readiness, "distance"),
    centeredStatus: indicatorStatus(readiness, "centered"),
    motionDetected:
      indicatorStatus(readiness, "motion") === "good" ||
      indicatorStatus(readiness, "motion") === "warning",
  });
}

export function applyEnhancementWarnings(
  manifest: CaptureSessionManifest,
  input: {
    jointMapAvailable?: boolean;
    readinessLimited?: boolean;
  }
): CaptureSessionManifest {
  const warnings = [...manifest.warnings];
  if (input.jointMapAvailable === false && !warnings.includes("joint_map_unavailable")) {
    warnings.push("joint_map_unavailable");
  }
  if (input.readinessLimited === true && !warnings.includes("readiness_limited")) {
    warnings.push("readiness_limited");
  }
  return mergeCaptureManifest(manifest, { warnings });
}

export function finalizeManifestForSubmit(
  manifest: CaptureSessionManifest,
  input: {
    repCaptureId?: string;
    durationMs?: number | null;
    beatMarkers?: number[];
    metronomeStartTimestampMs?: number | null;
    readinessSnapshot?: CaptureReadinessSnapshot | null;
    jointMapSnapshot?: JointMapPoseSnapshot | null;
    submittedAnyway?: boolean;
    videoWidth?: number;
    videoHeight?: number;
    fps?: number;
    mimeType?: string;
    fileExtension?: string;
    jointMapAvailable?: boolean;
    readinessLimited?: boolean;
  }
): CaptureSessionManifest {
  let next = mergeCaptureManifest(manifest, {
    repCaptureId: input.repCaptureId ?? manifest.repCaptureId,
    durationMs: input.durationMs ?? manifest.durationMs,
    beatMarkers: input.beatMarkers ?? manifest.beatMarkers,
    metronomeStartTimestampMs:
      input.metronomeStartTimestampMs ?? manifest.metronomeStartTimestampMs,
    submittedAnyway: input.submittedAnyway ?? manifest.submittedAnyway,
    videoWidth: input.videoWidth,
    videoHeight: input.videoHeight,
    fps: input.fps,
    mimeType: input.mimeType ?? manifest.mimeType,
    fileExtension: input.fileExtension ?? manifest.fileExtension,
  });

  const quality = computeCaptureQualityScore({
    readinessSnapshot: input.readinessSnapshot ?? null,
    jointMapSnapshot: input.jointMapSnapshot ?? null,
    cameraAngle: next.cameraAngle as AnalysisCameraAngle,
    durationMs: next.durationMs,
  });

  next = applyQualityToManifest(next, quality, {
    readinessSnapshot: input.readinessSnapshot,
    jointMapSnapshot: input.jointMapSnapshot,
  });

  next = applyEnhancementWarnings(next, {
    jointMapAvailable: input.jointMapAvailable,
    readinessLimited: input.readinessLimited,
  });

  return next;
}

export function serializeCaptureManifest(
  manifest: CaptureSessionManifest
): CaptureSessionManifest {
  return CaptureSessionManifestSchema.parse(manifest);
}

export function parseCaptureManifest(
  value: unknown
): CaptureSessionManifest | null {
  const parsed = CaptureSessionManifestSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
