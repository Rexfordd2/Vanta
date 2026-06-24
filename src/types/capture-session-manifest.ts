import { z } from "zod";
import { MovementIdSchema } from "./movements";

export const CaptureSourceSchema = z.enum(["record", "upload"]);
export type CaptureSource = z.infer<typeof CaptureSourceSchema>;

export const CaptureEntryPointSchema = z.enum(["grade", "game_mode"]);
export type CaptureEntryPoint = z.infer<typeof CaptureEntryPointSchema>;

export const CaptureResultDestinationSchema = z.enum([
  "grade_result",
  "game_result",
]);
export type CaptureResultDestination = z.infer<
  typeof CaptureResultDestinationSchema
>;

export const CaptureSoundModeSchema = z.enum(["light", "beep", "tone", "off"]);
export type CaptureSoundMode = z.infer<typeof CaptureSoundModeSchema>;

export const LowConfidenceFallbackModeSchema = z.enum([
  "hide_scores",
  "coach_review",
]);
export type LowConfidenceFallbackMode = z.infer<
  typeof LowConfidenceFallbackModeSchema
>;

export const ReadinessStatusSchema = z.enum([
  "good",
  "warning",
  "bad",
  "checking",
]);

export const SerializableReadinessIndicatorSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: ReadinessStatusSchema,
  helperText: z.string().optional(),
});

export const SerializableReadinessSnapshotSchema = z.object({
  indicators: z.array(SerializableReadinessIndicatorSchema),
  overall: ReadinessStatusSchema,
  poorReasons: z.array(z.string()),
  isExtremelyBad: z.boolean(),
});

export type SerializableReadinessSnapshot = z.infer<
  typeof SerializableReadinessSnapshotSchema
>;

export const SerializableJointMapSnapshotSchema = z.object({
  quality: z.enum(["good", "warning", "bad", "checking"]),
  visibleJointCount: z.number(),
  fullBodyVisible: z.boolean(),
  headTorsoHipsVisible: z.boolean(),
  anklesVisible: z.boolean(),
  centered: z.boolean(),
  tooClose: z.boolean(),
  helperText: z.string().nullable(),
});

export type SerializableJointMapSnapshot = z.infer<
  typeof SerializableJointMapSnapshotSchema
>;

export const CaptureSongContextSchema = z.object({
  title: z.string().optional(),
  artist: z.string().optional(),
  bpm: z.number().optional(),
});

export const CaptureSessionManifestSchema = z.object({
  captureSessionId: z.string().uuid(),
  repCaptureId: z.string().uuid().optional(),
  athleteId: z.string().uuid().optional(),
  createdAt: z.string(),
  source: CaptureSourceSchema,

  entryPoint: CaptureEntryPointSchema,
  gameModeId: z.string().optional(),
  challengeId: z.string().optional(),
  attemptId: z.string().uuid().optional(),
  movementId: MovementIdSchema,
  movementName: z.string().optional(),
  exerciseType: z.string().optional(),
  captureMovementToken: z.string().optional(),
  resultDestination: CaptureResultDestinationSchema,

  cameraAngle: z.string(),
  deviceType: z.string().optional(),
  browser: z.string().optional(),
  orientation: z.string().optional(),
  videoWidth: z.number().optional(),
  videoHeight: z.number().optional(),
  fps: z.number().optional(),
  durationMs: z.number().optional(),
  mimeType: z.string().optional(),
  fileExtension: z.string().optional(),

  captureQualityScore: z.number().min(0).max(100).optional(),
  readinessSnapshot: SerializableReadinessSnapshotSchema.optional(),
  jointMapSnapshot: SerializableJointMapSnapshotSchema.optional(),
  lightingStatus: ReadinessStatusSchema.optional(),
  bodyVisibilityStatus: ReadinessStatusSchema.optional(),
  cameraStabilityStatus: ReadinessStatusSchema.optional(),
  distanceStatus: ReadinessStatusSchema.optional(),
  centeredStatus: ReadinessStatusSchema.optional(),
  motionDetected: z.boolean().optional(),
  warnings: z.array(z.string()).default([]),

  rhythmEnabled: z.boolean().default(false),
  targetBpm: z.number().optional(),
  soundMode: CaptureSoundModeSchema.optional(),
  metronomeEnabled: z.boolean().optional(),
  beatMarkers: z.array(z.number()).optional(),
  metronomeStartTimestampMs: z.number().optional(),
  songContext: CaptureSongContextSchema.optional(),

  requiredSignals: z.array(z.string()).default([]),
  minimumConfidenceThreshold: z.number().default(35),
  allowLowConfidenceResult: z.boolean().default(false),
  lowConfidenceFallbackMode: LowConfidenceFallbackModeSchema.default(
    "hide_scores"
  ),

  captureTag: z.string(),
  submittedAnyway: z.boolean().optional(),
});

export type CaptureSessionManifest = z.infer<typeof CaptureSessionManifestSchema>;

export const DEFAULT_MINIMUM_CONFIDENCE_THRESHOLD = 35;
