"use server";

/**
 * Athlete App — Server Actions
 *
 * All mutations that persist to Supabase happen here.
 * Called only in production mode (FLAGS.demoMode === false).
 * Demo mode uses in-memory / localStorage state exclusively.
 */

import type { CaptureSessionManifest } from "@/types/capture-session-manifest";
import { parseCaptureManifest, createCaptureSessionManifest } from "@/lib/capture/capture-session-manifest";
import { isArenaCameraGameSlug } from "@/lib/arena/game-definition";
import { captureMovementTokenForExerciseType } from "@/lib/game/challenge-movement-map";
import { getTrainingGameChallenge } from "@/lib/game/training-game-config";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getServerScoreWriter } from "@/lib/supabase/server-writer";
import { getScoringModel } from "@/modules/scoring-models";
import { calculateSessionScore, calculateTrendScore } from "@/modules/session-trends";
import {
  createSession,
  updateSession,
  createRepCapture,
  updateRepCapture,
  upsertSessionScore,
  getRepAnalysisBundle,
} from "@/lib/supabase/repositories/sessions";
import {
  reconstructScoringResultFromBundle,
  fromRepBand,
} from "@/lib/supabase/repositories/coach-analysis-reconstructor";
import {
  createMission,
  listAthleteMissions,
  createAchievement,
  listAthleteAchievements,
} from "@/lib/supabase/repositories/missions";
import { readAthleteStateFromDb } from "@/lib/supabase/repositories/athlete-state-reader";
import { isStoredConfidenceSummaryComplete } from "@/lib/confidence-summary";
import type { DemoAthleteState } from "@/lib/demo-athlete-session";
import { MovementIdSchema, type MovementId } from "@/types/movements";
import type { AnalysisStatus, CameraAngle } from "@/lib/supabase/database.types";
import type {
  AnalysisCameraAngle,
  ConfidenceLevel,
  MovementScoringResult,
} from "@/types/analysis";
import { movementScoreLabel as deriveMovementScoreLabel } from "@/lib/analysis/movement-score";
import { ACHIEVEMENTS } from "@/modules/achievements";
import { getFaultById } from "@/modules/faults";
import { CUE_LIBRARY } from "@/modules/cues/library";
import { getSessionRole } from "@/lib/auth/session-role";
import {
  normalizeChallengeAttempt,
  type ChallengeAttemptSource,
} from "@/lib/game/challenge-attempts";
import { listChallengeTemplates } from "@/lib/game/challenge-templates";
import {
  buildPersonalLeaderboard,
  getChallengeReplayBreakdown,
  type ChallengeAttemptSummary,
} from "@/lib/game/personal-leaderboard";
import {
  createChallengeAttempt,
  listChallengeAttemptsForAthlete,
} from "@/lib/supabase/repositories/challenge-attempts";
import {
  createMusicTrack,
  deleteMusicTrack,
  getMusicTrackById,
  listAppPresetTracks,
  listMyMusicTracks,
} from "@/lib/supabase/repositories/music-tracks";
import {
  removeUploadedMp3ObjectIfPresent,
  uploadMp3MusicTrackForAthlete,
} from "@/lib/supabase/repositories/music-track-uploads";
import { normalizeManualMusicTrackForm, BPM_MAX, BPM_MIN } from "@/lib/music/music-track-validation";
import { BPM_TRUSTED_MAX, BPM_TRUSTED_MIN } from "@/lib/music/bpm-training";
import { createMusicTrackMp3SignedUrl } from "@/lib/supabase/storage";
import {
  authorizeAthleteRepVideoPlayback,
  loadAuthorizedPoseSamples,
  logPlaybackDiagnostic,
  mintAuthorizedRepVideoSignedUrl,
  REP_VIDEO_SIGNED_URL_TTL_SECONDS,
} from "@/lib/rep-analysis/rep-video-authorization";
import { loadGhostCandidates, type GhostCandidateList } from "@/lib/rep-analysis/ghost-candidates";
import { checkRateLimit, RATE_LIMITS } from "@/lib/server/rate-limit";
import { FLAGS } from "@/config/feature-flags";
import type { Json } from "@/lib/supabase/database.types";
import type { MusicTrackRecord } from "@/lib/supabase/types";
import { getSoundCloudReadiness, type SoundCloudReadiness } from "@/lib/soundcloud/soundcloud-config";
import {
  importSoundCloudTrack,
  resolveSoundCloudPermalink,
  searchSoundCloudTracks,
} from "@/lib/soundcloud/soundcloud-client";
import type {
  SoundCloudPlaybackMode,
  SoundCloudTrackSearchResult,
} from "@/lib/soundcloud/soundcloud-types";
import { getSpotifyReadiness, getSpotifyServerConfigOrNull, type SpotifyReadiness } from "@/lib/spotify/spotify-config";
import { enrichSpotifySearchResultsWithBpm } from "@/lib/spotify/spotify-bpm";
import { importSpotifyTrack, searchSpotifyTracks } from "@/lib/spotify/spotify-client";
import type {
  SpotifyBpmSource,
  SpotifyPlaybackMode,
  SpotifyTrackSearchResult,
} from "@/lib/spotify/spotify-types";
import { normalizeExerciseType, type ExerciseTypeId } from "@/lib/analysis/exercises";
import { getVelocityMetricsFromRawOutput } from "@/lib/analysis/velocity-provider";
import { normalizeCoachingNote } from "@/lib/coach/coaching-note-normalizer";
import type { LoadInput } from "@/types/load-input";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { runAnalysisForCaptureId } from "@/lib/rep-analysis/run-analysis-for-capture";
import { loadAthleteHouzeReporterConfig } from "@/lib/athlete-houze-reporter";
import { hasSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  runRepVideoPipelineWithClient,
  scheduleRepVideoPipeline,
} from "@/modules/rep-processing/rep-video-pipeline";
import {
  apiFail,
  apiOk,
  FRIENDLY_MESSAGES,
  type ApiResult,
} from "@/lib/server/api-result-types";
import { logServerFailure } from "@/lib/server/server-observability";
import {
  adaptRepCaptureSnapshotToTrainingGameScore,
  adaptRepResultToTrainingGameScore,
} from "@/lib/scoring/training-game-score-adapter";
import type { TrainingGameScore } from "@/types/training-game-score";

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function getAuthenticatedUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new Error("Not authenticated");
  }

  return { user, supabase };
}

/** Athlete mutations: auth + explicit athlete role (UI hiding is not enough). */
async function getAuthenticatedAthlete() {
  const auth = await getAuthenticatedUser();
  if (getSessionRole(auth.user) !== "athlete") {
    throw new Error("Forbidden: athlete role required");
  }
  return auth;
}

async function tryAthleteAuth(): Promise<
  ApiResult<Awaited<ReturnType<typeof getAuthenticatedAthlete>>>
> {
  try {
    return apiOk(await getAuthenticatedAthlete());
  } catch {
    return apiFail("UNAUTHORIZED", FRIENDLY_MESSAGES.UNAUTHORIZED);
  }
}

// ─── Load athlete state ───────────────────────────────────────────────────────

/**
 * Loads the full normalized athlete state from Supabase.
 * Returns null if the athlete has no history yet.
 */
export async function loadAthleteStateAction(): Promise<DemoAthleteState | null> {
  const { user, supabase } = await getAuthenticatedUser();
  return readAthleteStateFromDb(supabase, user.id);
}

// ─── Start session ────────────────────────────────────────────────────────────

/**
 * Creates an active session for the athlete.
 * Returns the new session ID.
 */
export async function startSessionAction(
  movementId: MovementId
): Promise<string> {
  const { user, supabase } = await getAuthenticatedUser();
  const role = getSessionRole(user);

  const session = await createSession(supabase, {
    athlete_id: user.id,
    movement_id: movementId,
    status: "active",
    source: "athlete_app",
    started_at: new Date().toISOString(),
  });

  if (role === "coach") {
    try {
      // Create initial mission for this session if none exists
      const activeMissions = await listAthleteMissions(supabase, user.id);
      const hasMissionForMovement = activeMissions.some(
        (m) =>
          m.movement_id === movementId &&
          (m.status === "assigned" || m.status === "in_progress")
      );

      if (!hasMissionForMovement) {
        // Bootstrap with a threshold mission at the trial pass threshold
        const scoringModel = getScoringModel(movementId);
        await createMission(supabase, {
          athlete_id: user.id,
          coach_id: user.id, // self-assigned until a coach is linked
          movement_id: movementId,
          goal_type: "score_target",
          status: "assigned",
          title: "Clear the Trial Standard",
          description: `Hit ${scoringModel.trialPassThreshold}+ on a clean rep.`,
          target_score: scoringModel.trialPassThreshold,
          due_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        });
      }
    } catch (error) {
      console.warn("[startSessionAction] mission bootstrap failed; session still created", {
        userId: user.id,
        movementId,
        error,
      });
    }
  }

  return session.id;
}

// ─── Submit rep ───────────────────────────────────────────────────────────────

export interface SubmitRepInput {
  sessionId: string;
  movementId: MovementId;
  source: "record" | "upload" | "model_only";
  cameraAngle: AnalysisCameraAngle;
  retryOfRepId?: string | null;
  clipLabel?: string;
  exerciseType?: string;
  loadInput?: LoadInput;
}

export interface SubmitRepResult {
  repCaptureId: string;
  repAnalysisId: string;
  totalScore: number;
  confidenceLevel: "high" | "medium" | "low";
  requiresReview: boolean;
}

// ─── Create rep capture row ───────────────────────────────────────────────────

/**
 * Input for the first phase of a two-phase upload: create the DB row before
 * the file has been uploaded to Storage. Returns the repCaptureId needed to
 * build the storage path, plus the athleteId for RLS-correct path construction.
 */
export interface CreateRepCaptureInput {
  sessionId: string;
  movementId: MovementId;
  source: "record" | "upload" | "model_only";
  cameraAngle: AnalysisCameraAngle;
  retryOfRepId?: string | null;
  clipLabel?: string | null;
  /**
   * Client-generated idempotency key for one deliberate submit.
   * Retries with the same key reuse the existing capture instead of inserting a duplicate.
   */
  clientActionKey?: string | null;
  /** Video duration in milliseconds, if known at capture time. */
  durationMs?: number | null;
  /** Camera frame rate (fps), stored in upload_metadata. */
  frameRate?: number | null;
  exerciseType?: ExerciseTypeId;
  loadInput?: LoadInput;
  /** Declared file details before Storage transfer; merged into upload_metadata. */
  fileIntent?: {
    originalFilename: string;
    fileSizeBytes: number;
    mimeType: string;
    /** Redundant JSON transport when top-level manifest args are dropped in flight. */
    captureManifestJson?: string | null;
  } | null;
  gameContext?: {
    gameModeId: string;
    challengeId: string;
    attemptId: string;
    arenaGame?: string;
  } | null;
  /** Optional rhythm cues captured during live recording (metronome start, target BPM). */
  rhythmCapture?: {
    targetBpm?: number | null;
    metronomeStartTimestampMs?: number | null;
  } | null;
  /** Unified capture session manifest (client-authored sensory/tag layer). */
  captureManifest?: CaptureSessionManifest | null;
  /** JSON-serialized manifest — preferred for server-action transport reliability. */
  captureManifestJson?: string | null;
}

function resolveCaptureManifestForInsert(
  input: Pick<
    CreateRepCaptureInput,
    "captureManifest" | "captureManifestJson" | "fileIntent"
  >
): CaptureSessionManifest | null {
  const manifestJsonCandidates = [
    input.captureManifestJson,
    input.fileIntent?.captureManifestJson,
  ];
  for (const candidate of manifestJsonCandidates) {
    if (!candidate?.trim()) continue;
    try {
      const parsed = parseCaptureManifest(JSON.parse(candidate));
      if (parsed) return parsed;
    } catch {
      // try next candidate
    }
  }
  if (input.captureManifest) {
    return parseCaptureManifest(input.captureManifest) ?? input.captureManifest;
  }
  return null;
}

function buildServerFallbackCaptureManifest(
  input: CreateRepCaptureInput
): CaptureSessionManifest {
  const gameContext = input.gameContext
    ? {
        gameModeId: input.gameContext.gameModeId,
        challengeId: input.gameContext.challengeId,
        attemptId: input.gameContext.attemptId,
      }
    : null;
  const challenge =
    gameContext != null
      ? getTrainingGameChallenge(gameContext.gameModeId, gameContext.challengeId)
      : null;

  return createCaptureSessionManifest({
    source: input.source === "model_only" ? "upload" : input.source,
    movementId: input.movementId,
    cameraAngle: input.cameraAngle,
    gameContext,
    exerciseType: challenge?.exerciseType ?? input.exerciseType,
    captureMovementToken: challenge
      ? captureMovementTokenForExerciseType(challenge.exerciseType)
      : undefined,
    targetBpm: input.rhythmCapture?.targetBpm ?? challenge?.targetBpm ?? undefined,
    rhythmEnabled:
      input.rhythmCapture?.targetBpm != null || challenge?.targetBpm != null,
  });
}

function resolveCaptureManifestForRepInsert(
  input: CreateRepCaptureInput
): CaptureSessionManifest {
  return (
    resolveCaptureManifestForInsert(input) ?? buildServerFallbackCaptureManifest(input)
  );
}

function manifestFieldsForRepInsert(
  manifest: CaptureSessionManifest | null,
  gameContext?: CreateRepCaptureInput["gameContext"]
) {
  const manifestJson = manifest
    ? (JSON.parse(JSON.stringify(manifest)) as Record<string, unknown>)
    : {};
  return {
    capture_manifest: manifestJson as Json,
    capture_tag: manifest?.captureTag ?? null,
    capture_quality_score: manifest?.captureQualityScore ?? null,
    challenge_attempt_id: manifest?.attemptId ?? gameContext?.attemptId ?? null,
  };
}

export interface CreateRepCaptureResult {
  repCaptureId: string;
  athleteId: string;
  sessionId: string;
  /** True when an existing capture was returned for the same clientActionKey. */
  reusedExisting?: boolean;
}

// ─── Analyze rep ──────────────────────────────────────────────────────────────

/**
 * Input for the second phase: run analysis against an already-created
 * rep_captures row, optionally supplying storage coordinates if a file was
 * uploaded between the two calls.
 */
export interface AnalyzeRepInput {
  repCaptureId: string;
  sessionId: string;
  movementId: MovementId;
  source: "record" | "upload" | "model_only";
  cameraAngle: AnalysisCameraAngle;
  retryOfRepId?: string | null;
  /** Supabase Storage object path for the video file. */
  videoPath?: string | null;
  /** Bucket that holds the video (usually "rep-videos"). */
  storageBucket?: string | null;
  /** Supabase Storage object path for the thumbnail. */
  thumbnailPath?: string | null;
  /** Bucket that holds the thumbnail (usually "rep-thumbnails"). */
  thumbnailBucket?: string | null;
  /** Video duration in milliseconds. */
  durationMs?: number | null;
  exerciseType?: ExerciseTypeId;
  loadInput?: LoadInput;
  /**
   * Optional browser-extracted BlazePose/MediaPipe-compatible frames sampled from the uploaded clip.
   */
  poseFrames?: LandmarkFrame[];
}

// ─── Rep analysis + video pipeline helpers ────────────────────────────────────

type AuthedSupabase = Awaited<ReturnType<typeof getAuthenticatedUser>>["supabase"];

async function buildSubmitRepResultFromDb(
  supabase: AuthedSupabase,
  repCaptureId: string
): Promise<SubmitRepResult> {
  const { data: analysis } = await supabase
    .from("rep_analyses")
    .select("id, confidence_summary")
    .eq("rep_capture_id", repCaptureId)
    .maybeSingle();

  const { data: cap } = await supabase
    .from("rep_captures")
    .select("primary_score")
    .eq("id", repCaptureId)
    .maybeSingle();

  const cs = (analysis?.confidence_summary ?? {}) as {
    level?: string;
    requiresReview?: boolean;
  };

  return {
    repCaptureId,
    repAnalysisId: analysis?.id ?? "",
    totalScore: Number(cap?.primary_score ?? 0),
    confidenceLevel: (cs.level as SubmitRepResult["confidenceLevel"]) ?? "medium",
    requiresReview: cs.requiresReview === true,
  };
}

/**
 * Single-call path (no video file): creates the rep capture row and runs
 * analysis in one server round-trip. Use `source: "model_only"` for the
 * Score-without-clip path. Legacy rows stored with `source: "record"` are
 * treated identically. Prefer the upload flow for real-world feedback.
 */
export async function runAthleteHouzeSyntheticCanaryAction(): Promise<SubmitRepResult> {
  const config = loadAthleteHouzeReporterConfig();
  if (!config) throw new Error("Synthetic canary is disabled.");

  const { user, supabase } = await getAuthenticatedUser();
  if (user.id !== config.canarySourceAthleteId) {
    throw new Error("Synthetic canary is unavailable for this account.");
  }

  const movementId: MovementId = "first-step-acceleration";
  const cameraAngle: AnalysisCameraAngle = "side";
  const session = await createSession(supabase, {
    athlete_id: user.id,
    movement_id: movementId,
    status: "active",
    source: "athlete_app",
    started_at: new Date().toISOString(),
  });
  const capture = await createRepCapture(supabase, {
    session_id: session.id,
    athlete_id: user.id,
    movement_id: movementId,
    camera_angle: cameraAngle,
    analysis_status: "processing",
    captured_at: new Date().toISOString(),
    upload_metadata: {
      source: "model_only",
      captureMode: "model_only",
      synthetic_test_data: true,
      externalAthleteId: config.canaryExternalAthleteId,
    },
  });

  return runAnalysisForCaptureId(supabase, user.id, capture.id, {
    sessionId: session.id,
    movementId,
    cameraAngle,
    requireAthleteHouzeDelivery: true,
  });
}

export async function submitRepAction(
  input: SubmitRepInput
): Promise<SubmitRepResult> {
  const { user, supabase } = await getAuthenticatedUser();

  const isModelOnly = input.source === "model_only" || input.source === "record";

  const capture = await createRepCapture(supabase, {
    session_id: input.sessionId,
    athlete_id: user.id,
    movement_id: input.movementId,
    camera_angle: input.cameraAngle as CameraAngle,
    analysis_status: "processing",
    captured_at: new Date().toISOString(),
    upload_metadata: {
      source: input.source,
      ...(isModelOnly ? { captureMode: "model_only" as const } : {}),
      cameraAngle: input.cameraAngle,
      retryOfRepId: input.retryOfRepId ?? null,
      clipLabel: input.clipLabel ?? null,
    },
  });

  return runAnalysisForCaptureId(supabase, user.id, capture.id, {
    sessionId: input.sessionId,
    movementId: input.movementId,
    cameraAngle: input.cameraAngle,
    retryOfRepId: input.retryOfRepId,
  });
}

/**
 * Phase 1 of a two-phase upload: inserts the rep_captures row in "queued"
 * status before any file transfer begins. Returns the repCaptureId so the
 * client can build the correct Storage path, and athleteId so the client can
 * satisfy the RLS-enforced path prefix.
 */
export async function createRepCaptureAction(
  input: CreateRepCaptureInput
): Promise<ApiResult<CreateRepCaptureResult>> {
  const parsed = MovementIdSchema.safeParse(input.movementId);
  if (!parsed.success) {
    logServerFailure({
      function: "createRepCaptureAction",
      step: "validate_movement",
      userId: null,
      videoId: null,
      errorCode: "VALIDATION_ERROR",
      message: "movement id failed schema",
      internalCause: parsed.error,
    });
    return apiFail("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR);
  }

  const auth = await tryAthleteAuth();
  if (!auth.success) return auth;

  const { checkRateLimit, RATE_LIMITS } = await import("@/lib/server/rate-limit");
  const uploadLimit = checkRateLimit(
    `upload:${auth.data.user.id}`,
    RATE_LIMITS.uploadInit
  );
  if (!uploadLimit.allowed) {
    return apiFail(
      "RATE_LIMITED",
      FRIENDLY_MESSAGES.RATE_LIMITED,
      { retryAfterSec: uploadLimit.retryAfterSec }
    );
  }

  // MIME / size gate when client declares file intent (upload initiation).
  if (input.fileIntent) {
    const mime = String(input.fileIntent.mimeType ?? "").toLowerCase();
    const allowed = ["video/mp4", "video/quicktime", "video/webm"];
    const base = mime.split(";")[0]?.trim() ?? "";
    if (!allowed.includes(base)) {
      return apiFail("VALIDATION_ERROR", "Unsupported video type.");
    }
    if (input.fileIntent.fileSizeBytes > 157286400) {
      return apiFail("VALIDATION_ERROR", "Video exceeds the 150 MiB limit.");
    }
  }

  const { user, supabase } = auth.data;

  const { finalizeStaleQueuedCapturesForAthlete, findCaptureByClientActionKey, isValidClientActionKey } =
    await import("@/lib/capture/capture-submission-guard");
  try {
    await finalizeStaleQueuedCapturesForAthlete(supabase, user.id);
  } catch {
    /* non-blocking */
  }

  const actionKey =
    typeof input.clientActionKey === "string" && isValidClientActionKey(input.clientActionKey)
      ? input.clientActionKey
      : null;

  if (actionKey) {
    const existing = await findCaptureByClientActionKey(supabase, user.id, actionKey);
    if (existing) {
      console.info("[createRepCaptureAction] reuse clientActionKey capture");
      return apiOk({
        repCaptureId: existing.id,
        athleteId: user.id,
        sessionId: input.sessionId,
        reusedExisting: true,
      });
    }
  }

  const resolvedManifest = resolveCaptureManifestForRepInsert(input);
  const manifestFields = manifestFieldsForRepInsert(resolvedManifest, input.gameContext);
  const insertPayload = {
    session_id: input.sessionId,
    athlete_id: user.id,
    movement_id: input.movementId,
    camera_angle: input.cameraAngle as CameraAngle,
    analysis_status: "queued" as const,
    captured_at: new Date().toISOString(),
    duration_ms: input.durationMs ?? null,
    ...manifestFields,
    upload_metadata: {
      source: input.source,
      cameraAngle: input.cameraAngle,
      retryOfRepId: input.retryOfRepId ?? null,
      clipLabel: input.clipLabel ?? null,
      frameRate: input.frameRate ?? null,
      ...(actionKey ? { clientActionKey: actionKey } : {}),
      ...(input.gameContext
        ? {
            trainingGame: {
              gameModeId: input.gameContext.gameModeId,
              challengeId: input.gameContext.challengeId,
              attemptId: input.gameContext.attemptId,
              ...(input.gameContext.arenaGame
                ? { arenaGame: input.gameContext.arenaGame }
                : {}),
            },
          }
        : {}),
      ...(input.rhythmCapture?.targetBpm != null
        ? { targetBpm: input.rhythmCapture.targetBpm }
        : {}),
      ...(input.rhythmCapture?.metronomeStartTimestampMs != null
        ? { metronomeStartTimestampMs: input.rhythmCapture.metronomeStartTimestampMs }
        : {}),
      ...(input.rhythmCapture?.targetBpm != null
        ? { metronomeSettings: { bpm: input.rhythmCapture.targetBpm } }
        : {}),
      ...(input.fileIntent
        ? {
            originalFilename: input.fileIntent.originalFilename,
            fileSizeBytes: input.fileIntent.fileSizeBytes,
            mimeType: input.fileIntent.mimeType,
            uploadIntentAt: new Date().toISOString(),
          }
        : {}),
    },
  };

  if (input.fileIntent) {
    console.info("[createRepCaptureAction] file intent (size only)", {
      fileSizeBytes: input.fileIntent.fileSizeBytes,
      mimeType: input.fileIntent.mimeType,
    });
  }

  const { data: capture, error } = await supabase
    .from("rep_captures")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error) {
    logServerFailure({
      function: "createRepCaptureAction",
      step: "insert_rep_capture",
      userId: user.id,
      videoId: null,
      errorCode: "VIDEO_DB_RECORD_FAILED",
      message: error.message ?? "insert failed",
      internalCause: error,
    });
    return apiFail("VIDEO_DB_RECORD_FAILED", FRIENDLY_MESSAGES.VIDEO_DB_RECORD_FAILED);
  }

  if (!capture) {
    logServerFailure({
      function: "createRepCaptureAction",
      step: "insert_rep_capture_empty",
      userId: user.id,
      videoId: null,
      errorCode: "VIDEO_DB_RECORD_FAILED",
      message: "insert returned no row",
    });
    return apiFail("VIDEO_DB_RECORD_FAILED", FRIENDLY_MESSAGES.VIDEO_DB_RECORD_FAILED);
  }

  return apiOk({
    repCaptureId: capture.id,
    athleteId: user.id,
    sessionId: input.sessionId,
  });
}

/**
 * Terminal-fail a capture when client pose extraction cannot decode usable frames.
 * Does not invent scores. Preserves the row for audit (no delete).
 */
export async function markRepCaptureExtractionFailedAction(input: {
  repCaptureId: string;
  category: string;
  guidance?: string;
}): Promise<ApiResult<{ failed: true }>> {
  const auth = await tryAthleteAuth();
  if (!auth.success) return auth;

  const { user, supabase } = auth.data;
  const category = String(input.category ?? "pose_extraction_failed").slice(0, 80);
  const guidance = String(
    input.guidance ??
      "This video could not be analyzed. Re-export as H.264 MP4 and upload again."
  ).slice(0, 500);

  const { data: row } = await supabase
    .from("rep_captures")
    .select("id, analysis_status, upload_metadata")
    .eq("id", input.repCaptureId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (!row) {
    return apiFail("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR);
  }

  const terminal: AnalysisStatus[] = [
    "completed",
    "published",
    "needs_review",
    "graded",
    "failed",
    "grading_failed",
  ];
  if (terminal.includes(row.analysis_status)) {
    return apiOk({ failed: true });
  }

  const prevMeta = (row.upload_metadata ?? {}) as Record<string, unknown>;
  const merged: Json = {
    ...prevMeta,
    poseExtractionCategory: category,
    poseExtractionFailedAt: new Date().toISOString(),
  };

  const { error } = await supabase
    .from("rep_captures")
    .update({
      analysis_status: "failed",
      upload_error: guidance,
      upload_metadata: merged,
    })
    .eq("id", input.repCaptureId)
    .eq("athlete_id", user.id);

  if (error) {
    return apiFail("VIDEO_DB_RECORD_FAILED", FRIENDLY_MESSAGES.VIDEO_DB_RECORD_FAILED);
  }
  return apiOk({ failed: true });
}

/**
 * After Storage upload succeeds: persist bucket/path and confirmed file metadata on
 * the rep row. Sets `analysis_status` to `uploaded` so the async video pipeline can run.
 * Preserves in-flight pipeline statuses (processing / processed / grading).
 */
export interface StampRepVideoUploadInput {
  repCaptureId: string;
  storageBucket: string;
  videoPath: string;
  file: {
    originalFilename: string;
    fileSizeBytes: number;
    mimeType: string;
    captureManifestJson?: string | null;
  };
  captureManifestJson?: string | null;
}

export async function stampRepVideoUploadAction(
  input: StampRepVideoUploadInput
): Promise<ApiResult<{ stamped: true }>> {
  const auth = await tryAthleteAuth();
  if (!auth.success) return auth;

  const { user, supabase } = auth.data;

  console.info("[stampRepVideoUploadAction] start", { repCaptureId: input.repCaptureId });

  const { data: row, error: fetchError } = await supabase
    .from("rep_captures")
    .select("id, athlete_id, analysis_status, movement_id, camera_angle, upload_metadata")
    .eq("id", input.repCaptureId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (fetchError) {
    logServerFailure({
      function: "stampRepVideoUploadAction",
      step: "fetch_rep_capture",
      userId: user.id,
      videoId: input.repCaptureId,
      errorCode: "VIDEO_DB_RECORD_FAILED",
      message: fetchError.message ?? "select failed",
      internalCause: fetchError,
    });
    return apiFail("VIDEO_DB_RECORD_FAILED", FRIENDLY_MESSAGES.VIDEO_DB_RECORD_FAILED);
  }

  if (!row) {
    logServerFailure({
      function: "stampRepVideoUploadAction",
      step: "fetch_rep_capture_missing",
      userId: user.id,
      videoId: input.repCaptureId,
      errorCode: "VALIDATION_ERROR",
      message: "rep row missing or wrong owner",
    });
    return apiFail(
      "VALIDATION_ERROR",
      "This rep could not be loaded. Try uploading again or start a new capture."
    );
  }

  const terminal: AnalysisStatus[] = ["completed", "published", "needs_review", "graded"];
  if (terminal.includes(row.analysis_status)) {
    return apiFail(
      "VALIDATION_ERROR",
      "This rep is already finished, so the upload can’t be confirmed."
    );
  }

  const prevMeta = (row.upload_metadata ?? {}) as Record<string, unknown>;
  const mergedUploadMetadata: Json = {
    ...prevMeta,
    originalFilename: input.file.originalFilename,
    fileSizeBytes: input.file.fileSizeBytes,
    mimeType: input.file.mimeType,
    videoStoredAt: new Date().toISOString(),
    processingLeaseUntil: null,
  };

  const inFlight: AnalysisStatus[] = ["processing", "processed", "grading"];
  const nextStatus: AnalysisStatus = inFlight.includes(row.analysis_status)
    ? row.analysis_status
    : "uploaded";

  const manifestFields = manifestFieldsForRepInsert(
    resolveCaptureManifestForInsert({
      captureManifestJson:
        input.captureManifestJson ?? input.file.captureManifestJson ?? null,
      fileIntent: input.file,
    }) ??
      buildServerFallbackCaptureManifest({
        sessionId: "",
        movementId: row.movement_id as MovementId,
        source: "upload",
        cameraAngle: (row.camera_angle as AnalysisCameraAngle) ?? "side",
        gameContext:
          prevMeta.trainingGame &&
          typeof prevMeta.trainingGame === "object" &&
          prevMeta.trainingGame != null
            ? {
                gameModeId: String(
                  (prevMeta.trainingGame as Record<string, unknown>).gameModeId ?? ""
                ),
                challengeId: String(
                  (prevMeta.trainingGame as Record<string, unknown>).challengeId ?? ""
                ),
                attemptId: String(
                  (prevMeta.trainingGame as Record<string, unknown>).attemptId ?? ""
                ),
                ...(isArenaCameraGameSlug(
                  String((prevMeta.trainingGame as Record<string, unknown>).arenaGame ?? "")
                )
                  ? {
                      arenaGame: String(
                        (prevMeta.trainingGame as Record<string, unknown>).arenaGame
                      ),
                    }
                  : {}),
              }
            : null,
        rhythmCapture:
          typeof prevMeta.targetBpm === "number"
            ? { targetBpm: prevMeta.targetBpm }
            : null,
      })
  );

  const { error: updateError } = await supabase
    .from("rep_captures")
    .update({
      video_path: input.videoPath,
      storage_bucket: input.storageBucket,
      upload_metadata: mergedUploadMetadata,
      analysis_status: nextStatus,
      upload_error: null,
      ...(manifestFields.capture_manifest &&
      Object.keys(manifestFields.capture_manifest as object).length > 0
        ? manifestFields
        : {}),
    })
    .eq("id", input.repCaptureId)
    .eq("athlete_id", user.id);

  if (updateError) {
    logServerFailure({
      function: "stampRepVideoUploadAction",
      step: "update_rep_capture",
      userId: user.id,
      videoId: input.repCaptureId,
      errorCode: "VIDEO_DB_RECORD_FAILED",
      message: updateError.message ?? "update failed",
      internalCause: updateError,
    });
    return apiFail("VIDEO_DB_RECORD_FAILED", FRIENDLY_MESSAGES.VIDEO_DB_RECORD_FAILED);
  }

  console.info("[stampRepVideoUploadAction] stamped storage coordinates", {
    repCaptureId: input.repCaptureId,
  });

  return apiOk({ stamped: true });
}

/**
 * Phase 2 of a two-phase upload: stamps the storage coordinates onto the
 * rep_captures row, then runs the analysis pipeline and returns the result.
 * If no storage paths are supplied the row is still analyzed (Phase 1 scoring
 * is seeded and does not require actual video bytes).
 */
export async function analyzeRepAction(
  input: AnalyzeRepInput
): Promise<ApiResult<SubmitRepResult>> {
  const parsed = MovementIdSchema.safeParse(input.movementId);
  if (!parsed.success) {
    logServerFailure({
      function: "analyzeRepAction",
      step: "validate_movement",
      userId: null,
      videoId: input.repCaptureId,
      errorCode: "VALIDATION_ERROR",
      message: "invalid movement id",
      internalCause: parsed.error,
    });
    return apiFail("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR);
  }

  const auth = await tryAthleteAuth();
  if (!auth.success) return auth;

  const { user, supabase } = auth.data;

  console.info("[analyzeRepAction] start", {
    repCaptureId: input.repCaptureId,
    hasVideoPath: input.videoPath != null,
  });

  try {
    await updateRepCapture(supabase, input.repCaptureId, {
      ...(input.videoPath != null
        ? { video_path: input.videoPath, storage_bucket: input.storageBucket ?? null }
        : { analysis_status: "processing" }),
      ...(input.thumbnailPath != null
        ? {
            thumbnail_path: input.thumbnailPath,
            thumbnail_bucket: input.thumbnailBucket ?? null,
          }
        : {}),
      ...(input.durationMs != null ? { duration_ms: input.durationMs } : {}),
    });

    if (input.videoPath != null && input.storageBucket != null) {
      await runRepVideoPipelineWithClient(supabase, input.repCaptureId, {
        expectedAthleteId: user.id,
        poseFramesOverride: input.poseFrames,
      });
      return apiOk(await buildSubmitRepResultFromDb(supabase, input.repCaptureId));
    }
    const scored = await runAnalysisForCaptureId(supabase, user.id, input.repCaptureId, {
      sessionId: input.sessionId,
      movementId: input.movementId,
      cameraAngle: input.cameraAngle,
      retryOfRepId: input.retryOfRepId,
      poseFrames: input.poseFrames,
    });
    return apiOk(scored);
  } catch (err) {
    const msg = (err instanceof Error ? err.message : "Analysis failed unexpectedly.").slice(
      0,
      2000
    );
    logServerFailure({
      function: "analyzeRepAction",
      step: "analysis_pipeline",
      userId: user.id,
      videoId: input.repCaptureId,
      errorCode: "VIDEO_PROCESSING_FAILED",
      message: msg,
      internalCause: err,
    });
    await supabase
      .from("rep_captures")
      .update({
        analysis_status: "failed",
        upload_error: msg,
      })
      .eq("id", input.repCaptureId)
      .eq("athlete_id", user.id);
    return apiFail("VIDEO_PROCESSING_FAILED", FRIENDLY_MESSAGES.VIDEO_PROCESSING_FAILED);
  }
}

// ─── Finish session ───────────────────────────────────────────────────────────

/**
 * Closes a session, computes session score + trend score, and grants
 * any achievements earned in the session.
 */
export async function finishSessionAction(sessionId: string): Promise<void> {
  const { user, supabase } = await getAuthenticatedUser();

  // Close the session
  await updateSession(supabase, sessionId, {
    status: "completed",
    ended_at: new Date().toISOString(),
  });

  // Fetch all rep analyses for this session
  const { data: captures } = await supabase
    .from("rep_captures")
    .select("id, movement_id")
    .eq("session_id", sessionId)
    .eq("athlete_id", user.id);

  if (!captures || captures.length === 0) return;

  const captureIds = captures.map((c) => c.id);
  const movementId = captures[0].movement_id;

  const { data: analyses } = await supabase
    .from("rep_analyses")
    .select("primary_score, confidence_summary, score_breakdown, raw_output")
    .in("rep_capture_id", captureIds)
    .neq("status", "needs_review"); // only scored reps

  if (!analyses || analyses.length === 0) return;

  // Reconstruct lightweight scoring results for session scoring
  type JsonObj = Record<string, unknown>;
  const repResults = analyses
    .map((a) => {
      const scoreBd = (a.score_breakdown ?? {}) as JsonObj;
      const confSum = (a.confidence_summary ?? {}) as JsonObj;
      const rawOut = (a.raw_output ?? {}) as JsonObj;
      const primaryScore = a.primary_score ?? Number(scoreBd.totalScore) ?? 0;
      const qualityScore = Number(scoreBd.qualityScore) ?? 0;
      const confidenceScore = Number(confSum.score) ?? 0;
      const requiresReview = Boolean(confSum.requiresReview);
      const rawMetrics = (rawOut.metricScores ?? []) as {
        metricId: string;
        label: string;
        dimension: "quality" | "output";
        score: number;
        band: string;
        weight: number;
        confidenceScore: number;
        rawValue?: number | null;
      }[];

      return {
        repId: "temp",
        movementId: movementId as MovementId,
        totalScore: primaryScore,
        qualityScore,
        outputScore: null,
        consistencyScore: null,
        confidenceScore,
        confidenceRating: {
          score: confidenceScore,
          level: "medium" as const,
          requiresReview,
          reasons: [],
        },
        band: "developing" as const,
        metricScores: rawMetrics,
        detectedFaults: [],
        recommendedCues: [],
        primaryFault: null,
        primaryCue: null,
        nextAction: "retry" as const,
        provider: "production",
        adapterId: "production-v1",
        analyzedAt: new Date().toISOString(),
        notes: [],
        publishedToAthlete: !requiresReview,
      } as MovementScoringResult;
    });

  // ── Compute and persist session score ───────────────────────────────────────
  const sessionScore = calculateSessionScore(
    sessionId,
    movementId,
    repResults
  );

  await upsertSessionScore(supabase, {
    session_id: sessionId,
    athlete_id: user.id,
    movement_id: movementId,
    rep_count: repResults.length,
    overall_score: sessionScore.totalScore,
    average_score: sessionScore.totalScore,
    score_breakdown: {
      totalScore: sessionScore.totalScore,
      qualityScore: sessionScore.qualityScore,
      bestScore: sessionScore.bestScore,
      latestScore: sessionScore.latestScore,
      consistencyScore: sessionScore.consistencyScore,
      band: sessionScore.band,
    },
    published_at: new Date().toISOString(),
  });

  // ── Compute trend score across sessions ─────────────────────────────────────
  const { data: allSessionScores } = await supabase
    .from("session_scores")
    .select("overall_score, score_breakdown")
    .eq("athlete_id", user.id)
    .eq("movement_id", movementId)
    .order("created_at", { ascending: true });

  if (allSessionScores && allSessionScores.length >= 1) {
    const historicalSessions = allSessionScores.map((ss) => {
      const bd = (ss.score_breakdown ?? {}) as JsonObj;
      return {
        sessionId: "hist",
        movementId: movementId as MovementId,
        repCount: 1,
        totalScore: ss.overall_score ?? 0,
        qualityScore: Number(bd.qualityScore) || 0,
        outputScore: null,
        consistencyScore: Number(bd.consistencyScore) || null,
        confidenceScore: 80,
        band: "developing" as const,
        bestScore: Number(bd.bestScore) || 0,
        latestScore: Number(bd.latestScore) || 0,
        primaryFault: null,
        primaryCue: null,
      };
    });

    const trend = calculateTrendScore(movementId, historicalSessions);

    await supabase.from("trend_scores").insert({
      athlete_id: user.id,
      movement_id: movementId,
      session_id: sessionId,
      source: "session_end",
      trend_date: new Date().toISOString().split("T")[0],
      score: trend.latestScore,
      baseline_score: trend.baselineScore,
      delta_score: trend.deltaScore,
      rolling_average: trend.averageScore,
      score_breakdown: {
        direction: trend.direction,
        sessionCount: trend.sessionCount,
        averageScore: trend.averageScore,
        confidenceScore: trend.confidenceScore,
      },
    });
  }

  // ── Grant achievements ───────────────────────────────────────────────────────
  await grantSessionAchievementsAction(user.id, sessionId, sessionScore, supabase);
}

// ─── Grant achievements ───────────────────────────────────────────────────────

// ─── Rep capture access ───────────────────────────────────────────────────────

/**
 * A public-safe snapshot of a rep_captures row for use in the processing page.
 * Contains only the fields the client needs to render status and clip metadata.
 */
export interface RepCaptureSnapshot {
  id: string;
  sessionId: string;
  movementId: string;
  analysisStatus: AnalysisStatus;
  cameraAngle: string | null;
  durationMs: number | null;
  videoPath: string | null;
  capturedAt: string;
  uploadMetadata: Record<string, unknown>;
  captureManifest: Record<string, unknown>;
  captureTag: string | null;
  captureQualityScore: number | null;
  challengeAttemptId: string | null;
  /** Populated when analysis_status is `failed` (or a stale error is still present). */
  uploadError: string | null;
}

/**
 * Loads a rep_captures row by ID and verifies the authenticated athlete owns
 * it. Returns null if the rep does not exist or belongs to another athlete —
 * intentionally indistinguishable to avoid leaking enumeration information.
 */
export async function getRepCaptureForAthleteAction(
  repId: string
): Promise<RepCaptureSnapshot | null> {
  const { user, supabase } = await getAuthenticatedUser();

  const { data } = await supabase
    .from("rep_captures")
    .select("*")
    .eq("id", repId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (!data) return null;

  return {
    id: data.id,
    sessionId: data.session_id,
    movementId: data.movement_id,
    analysisStatus: data.analysis_status,
    cameraAngle: data.camera_angle,
    durationMs: data.duration_ms,
    videoPath: data.video_path,
    capturedAt: data.captured_at,
    uploadMetadata: (data.upload_metadata ?? {}) as Record<string, unknown>,
    captureManifest: (data.capture_manifest ?? {}) as Record<string, unknown>,
    captureTag: data.capture_tag ?? null,
    captureQualityScore:
      data.capture_quality_score != null ? Number(data.capture_quality_score) : null,
    challengeAttemptId: data.challenge_attempt_id ?? null,
    uploadError: data.upload_error ?? null,
  };
}

export type TriggerAnalysisSuccessData =
  | {
      outcome: "triggered";
      repCaptureId: string;
      repAnalysisId?: string;
      totalScore?: number;
      /** Server-acked pose frames from sidecar / DB (0 when absent). */
      poseFrameCount?: number;
    }
  | { outcome: "already_complete"; repCaptureId: string; poseFrameCount?: number };

export type TriggerRepAnalysisActionResult = ApiResult<TriggerAnalysisSuccessData>;

/**
 * Triggers (or re-triggers) analysis for a rep_captures row owned by the
 * authenticated athlete.
 *
 * - Reps with a stored video: stamps `processing`, clears any stale processing
 *   lease metadata, then runs the server-side video pipeline (HTTP worker when
 *   INTERNAL_REP_VIDEO_PIPELINE_SECRET and a public origin are configured;
 *   otherwise `after()` runs the job with the service role).
 * - Reps without video: stamps `processing` and runs `runAnalysisForCaptureId`.
 * - Terminal statuses → `already_complete`.
 */
export async function triggerRepAnalysisFromCaptureAction(
  repId: string,
  opts?: { expectedPoseFrameCount?: number }
): Promise<TriggerRepAnalysisActionResult> {
  const auth = await tryAthleteAuth();
  if (!auth.success) return auth;

  const { user, supabase } = auth.data;

  const { data } = await supabase
    .from("rep_captures")
    .select("*")
    .eq("id", repId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (!data) {
    logServerFailure({
      function: "triggerRepAnalysisFromCaptureAction",
      step: "load_rep_capture",
      userId: user.id,
      videoId: repId,
      errorCode: "VALIDATION_ERROR",
      message: "Rep row missing or wrong owner",
    });
    return apiFail(
      "VALIDATION_ERROR",
      "This rep could not be loaded. Try capturing again or go back to your session list."
    );
  }

  const terminalStatuses: AnalysisStatus[] = ["completed", "published", "needs_review", "graded"];
  if (terminalStatuses.includes(data.analysis_status)) {
    return apiOk({ outcome: "already_complete", repCaptureId: repId });
  }

  const parsed = MovementIdSchema.safeParse(data.movement_id);
  if (!parsed.success) {
    await supabase
      .from("rep_captures")
      .update({
        analysis_status: "failed",
        upload_error: `Unknown movement: ${data.movement_id}`.slice(0, 2000),
      })
      .eq("id", repId)
      .eq("athlete_id", user.id);
    logServerFailure({
      function: "triggerRepAnalysisFromCaptureAction",
      step: "validate_movement",
      userId: user.id,
      videoId: repId,
      errorCode: "VALIDATION_ERROR",
      message: "Stored movement id invalid",
      internalCause: parsed.error,
    });
    return apiFail(
      "VALIDATION_ERROR",
      "This rep references an unsupported movement. Start a new capture."
    );
  }

  try {
    const hasVideo = Boolean(data.video_path && data.storage_bucket);
    const meta = (data.upload_metadata ?? {}) as Record<string, unknown>;
    const abandonedUploadIntent =
      data.analysis_status === "queued" &&
      !hasVideo &&
      (meta.source === "upload" || meta.source === "record") &&
      (typeof meta.fileSizeBytes === "number" || typeof meta.mimeType === "string");

    // Abandoned upload: capture created with file intent but never stamped — do not leave queued forever.
    if (abandonedUploadIntent) {
      const mergedUploadMetadata: Json = {
        ...meta,
        poseExtractionCategory: "queued_without_video",
        staleQueuedFinalizedAt: new Date().toISOString(),
      };
      await supabase
        .from("rep_captures")
        .update({
          analysis_status: "failed",
          upload_error:
            "Upload did not finish before analysis. Submit the clip again — no score was created.",
          upload_metadata: mergedUploadMetadata,
        })
        .eq("id", repId)
        .eq("athlete_id", user.id);
      return apiFail(
        "VIDEO_UPLOAD_FAILED",
        "Upload did not finish. Submit the clip again."
      );
    }

    if (hasVideo) {
      let sidecarPoseFrameCount = 0;
      try {
        const { buildRepPoseSidecarPath } = await import("@/lib/supabase/storage");
        const sidecarPath = buildRepPoseSidecarPath(data.video_path!);
        const { data: sidecarBlob } = await supabase.storage
          .from(data.storage_bucket!)
          .download(sidecarPath);
        if (sidecarBlob) {
          const text = await sidecarBlob.text();
          const parsed = JSON.parse(text) as unknown;
          if (Array.isArray(parsed)) sidecarPoseFrameCount = parsed.length;
        }
      } catch {
        sidecarPoseFrameCount = 0;
      }

      const expected = opts?.expectedPoseFrameCount;
      if (
        typeof expected === "number" &&
        Number.isFinite(expected) &&
        expected > 0 &&
        sidecarPoseFrameCount !== expected
      ) {
        const prevMeta = (data.upload_metadata ?? {}) as Record<string, unknown>;
        const merged: Json = {
          ...prevMeta,
          poseExtractionCategory: "pose_handoff_failed",
          poseHandoffClientFrames: expected,
          poseHandoffServerFrames: sidecarPoseFrameCount,
          poseExtractionFailedAt: new Date().toISOString(),
        };
        await supabase
          .from("rep_captures")
          .update({
            analysis_status: "failed",
            upload_error:
              "Pose evidence could not be delivered for grading. Submit the clip again.",
            upload_metadata: merged,
          })
          .eq("id", repId)
          .eq("athlete_id", user.id);
        return apiFail(
          "VIDEO_PROCESSING_FAILED",
          "Pose evidence could not be delivered for grading. Submit the clip again."
        );
      }

      if (hasSupabaseServiceRoleEnv()) {
        const prevMeta = (data.upload_metadata ?? {}) as Record<string, unknown>;
        const mergedUploadMetadata: Json = {
          ...prevMeta,
          processingLeaseUntil: null,
          pipelineEnqueuedAt: new Date().toISOString(),
          ...(sidecarPoseFrameCount > 0
            ? { serverAckPoseFrameCount: sidecarPoseFrameCount }
            : {}),
        };
        console.info("[triggerRepAnalysisFromCaptureAction] enqueue video pipeline", { repId });

        const { error: enqueueStampError } = await supabase
          .from("rep_captures")
          .update({
            analysis_status: "processing",
            upload_error: null,
            upload_metadata: mergedUploadMetadata,
          })
          .eq("id", repId)
          .eq("athlete_id", user.id);

        if (enqueueStampError) {
          logServerFailure({
            function: "triggerRepAnalysisFromCaptureAction",
            step: "enqueue_stamp",
            userId: user.id,
            videoId: repId,
            errorCode: "VIDEO_DB_RECORD_FAILED",
            message: enqueueStampError.message ?? "enqueue stamp failed",
            internalCause: enqueueStampError,
          });
          throw new Error(enqueueStampError.message ?? "enqueue_stamp_failed");
        }

        scheduleRepVideoPipeline(repId);
        return apiOk({
          outcome: "triggered",
          repCaptureId: repId,
          poseFrameCount: sidecarPoseFrameCount,
        });
      }
      await runRepVideoPipelineWithClient(supabase, repId, {
        expectedAthleteId: user.id,
      });
      const snapshot = await buildSubmitRepResultFromDb(supabase, repId);
      return apiOk({
        outcome: "triggered",
        repCaptureId: repId,
        repAnalysisId: snapshot.repAnalysisId,
        totalScore: snapshot.totalScore,
        poseFrameCount: sidecarPoseFrameCount,
      });
    }

    await supabase
      .from("rep_captures")
      .update({ analysis_status: "processing" })
      .eq("id", repId)
      .eq("athlete_id", user.id);

    const result = await runAnalysisForCaptureId(supabase, user.id, repId, {
      sessionId: data.session_id,
      movementId: parsed.data,
      cameraAngle: (data.camera_angle ?? "side") as AnalysisCameraAngle,
    });

    return apiOk({
      outcome: "triggered",
      repCaptureId: repId,
      repAnalysisId: result.repAnalysisId,
      totalScore: result.totalScore,
    });
  } catch (err) {
    const msg = (err instanceof Error ? err.message : "Analysis failed unexpectedly.").slice(
      0,
      2000
    );
    logServerFailure({
      function: "triggerRepAnalysisFromCaptureAction",
      step: "analysis_pipeline",
      userId: user.id,
      videoId: repId,
      errorCode: "VIDEO_PROCESSING_FAILED",
      message: msg,
      internalCause: err,
    });
    await supabase
      .from("rep_captures")
      .update({
        analysis_status: "failed",
        upload_error: msg,
      })
      .eq("id", repId)
      .eq("athlete_id", user.id);

    return apiFail("VIDEO_PROCESSING_FAILED", FRIENDLY_MESSAGES.VIDEO_PROCESSING_FAILED);
  }
}

// ─── Rep result ───────────────────────────────────────────────────────────────

/** Serialisable rep result returned to the client for the result and breakdown pages. */
export interface RepResultData {
  repId: string;
  sessionId: string;
  movementId: string;
  capturedAt: string;
  source: "record" | "upload" | "model_only";
  cameraAngle: string | null;
  retryOfRepId: string | null;
  totalScore: number;
  qualityScore: number;
  confidenceScore: number;
  confidenceLevel: "high" | "medium" | "low";
  /**
   * False when `confidence_summary` in the DB is missing or incomplete. In that
   * case `confidenceLevel` / `confidenceScore` are reconstructor fallbacks and
   * must not drive low-confidence UI.
   */
  confidenceKnown: boolean;
  /** Populated from stored analysis when `confidenceKnown` is true. */
  confidenceReasons: string[];
  requiresReview: boolean;
  /**
   * True once a coach has approved or overridden this rep. When requiresReview
   * is true and publishedToAthlete is false the result is still awaiting review.
   * When publishedToAthlete becomes true the LowConfidenceBanner should switch
   * from "awaiting" to "reviewed" state.
   */
  publishedToAthlete: boolean;
  band: string;
  primaryFaultName: string | null;
  primaryFaultSeverity: "critical" | "major" | "minor" | null;
  primaryFaultObservation: string | null;
  primaryFaultId: string | null;
  primaryCueText: string | null;
  primaryCueCoachNote: string | null;
  nextAction: string | null;
  /** Structured automated leak classification from score_breakdown. */
  leakClassification: {
    kind: "material_leak" | "no_material_leak" | "ungraded";
    rule: string;
    threshold: number | null;
    evidenceMetricIds: string[];
    effectiveScore: number | null;
  } | null;
  /**
   * Provenance label for the athlete UI:
   * automated | coach_reviewed | insufficient_data
   */
  resultProvenance: "automated" | "coach_reviewed" | "insufficient_data";
  metricScores: Array<{
    metricId: string;
    label: string;
    score: number;
    confidenceScore: number;
    band: string;
    weight: number;
  }>;
  detectedFaults: Array<{
    faultId: string;
    name: string;
    severity: "critical" | "major" | "minor";
    impactScore: number;
    observation: string | undefined;
  }>;
  recommendedCues: Array<{
    cueId: string;
    athleteCue: string;
    coachNote: string;
    priority: number;
  }>;
  analyzedAt: string;
  hasComparisonRep: boolean;
  /** Coach feedback from `coach_reviews.notes` when published after review. */
  coachReviewNote: string | null;
  /** Populated when `score_breakdown.videoGrade` exists on the analysis row. */
  videoGrading: VideoGradingUi | null;
  captureTag: string | null;
  captureManifest: Record<string, unknown>;
  challengeAttemptId: string | null;
  gameModeId: string | null;
  challengeId: string | null;
  gameAttemptId: string | null;
  arenaGame: string | null;
  /** True when a private storage object exists for this capture (no path leaked). */
  hasStoredVideo: boolean;
}

export interface VideoGradingUi {
  sufficient: boolean;
  overallScore: number | null;
  movementQualityScore: number | null;
  jointAlignmentScore: number | null;
  velocityScore: number | null;
  tempoSyncScore: number | null;
  repConsistencyScore: number | null;
  normalizedWeights: Record<string, number>;
  coachingTips: string[];
  strengths: string[];
  improvements: string[];
  insufficientReasons: string[];
}

function videoGradingFromScoreBreakdown(scoreBreakdown: unknown): VideoGradingUi | null {
  const bd = (scoreBreakdown ?? {}) as Record<string, unknown>;
  const vg = bd.videoGrade;
  if (!vg || typeof vg !== "object") return null;
  const o = vg as Record<string, unknown>;
  const nwRaw = o.normalizedWeights;
  const normalizedWeights: Record<string, number> = {};
  if (nwRaw && typeof nwRaw === "object" && !Array.isArray(nwRaw)) {
    for (const [k, val] of Object.entries(nwRaw as Record<string, unknown>)) {
      if (typeof val === "number" && Number.isFinite(val)) {
        normalizedWeights[k] = val;
      }
    }
  }
  const nums = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const strList = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    sufficient: Boolean(o.sufficient),
    overallScore: nums(o.overall_score),
    movementQualityScore: nums(o.movement_quality_score),
    jointAlignmentScore: nums(o.joint_alignment_score),
    velocityScore: nums(o.velocity_score),
    tempoSyncScore: nums(o.tempo_sync_score),
    repConsistencyScore: nums(o.rep_consistency_score),
    normalizedWeights,
    coachingTips: strList(o.coaching_tips),
    strengths: strList(o.strengths),
    improvements: strList(o.improvements),
    insufficientReasons: strList(o.insufficientReasons),
  };
}

function mergePublishedCoachReviewIntoRepResult(
  base: RepResultData,
  movementId: MovementId,
  publishedToAthlete: boolean,
  row: {
    corrected_score: number | null;
    corrected_fault_id: string | null;
    corrected_cue_id: string | null;
    notes: string | null;
    review_payload: unknown;
  } | null
): RepResultData {
  if (!publishedToAthlete || !row) {
    return { ...base, coachReviewNote: null };
  }

  const note = row.notes?.trim() || null;
  const payload = (row.review_payload ?? {}) as { status?: string };
  const isOverride = payload.status === "overridden";

  if (!isOverride) {
    return { ...base, coachReviewNote: note };
  }

  let totalScore = base.totalScore;
  if (row.corrected_score != null && Number.isFinite(Number(row.corrected_score))) {
    totalScore = Math.round(Number(row.corrected_score));
  }

  let primaryFaultName = base.primaryFaultName;
  let primaryFaultSeverity = base.primaryFaultSeverity;
  if (row.corrected_fault_id) {
    const fd = getFaultById(movementId, row.corrected_fault_id);
    if (fd) {
      primaryFaultName = fd.name;
      primaryFaultSeverity = fd.severity;
    }
  }

  let primaryCueText = base.primaryCueText;
  let primaryCueCoachNote = base.primaryCueCoachNote;
  if (row.corrected_cue_id) {
    const cueDef = (CUE_LIBRARY[movementId] ?? []).find((c) => c.id === row.corrected_cue_id);
    if (cueDef) {
      primaryCueText = cueDef.athleteCue;
      primaryCueCoachNote = cueDef.coachNote;
    }
  }

  return {
    ...base,
    totalScore,
    primaryFaultName,
    primaryFaultSeverity,
    primaryCueText,
    primaryCueCoachNote,
    coachReviewNote: note,
    resultProvenance: "coach_reviewed",
  };
}

/**
 * Loads a rep capture + full analysis bundle for the authenticated athlete and
 * returns a flat, serialisable snapshot. Returns null when not found or if
 * analysis has not completed yet.
 */
export async function getRepResultForAthleteAction(
  repId: string
): Promise<RepResultData | null> {
  const { user, supabase } = await getAuthenticatedUser();

  const { data: capture } = await supabase
    .from("rep_captures")
    .select("*")
    .eq("id", repId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (!capture) return null;

  const bundle = await getRepAnalysisBundle(supabase, repId);
  if (!bundle) return null;

  const result = reconstructScoringResultFromBundle(
    bundle.analysis,
    bundle.metrics,
    bundle.faults,
    bundle.cues
  );

  const confidenceKnown = isStoredConfidenceSummaryComplete(
    bundle.analysis.confidence_summary
  );

  const uploadMeta = (capture.upload_metadata ?? {}) as Record<string, unknown>;
  const trainingGame = uploadMeta.trainingGame as
    | {
        gameModeId?: string;
        challengeId?: string;
        attemptId?: string;
        arenaGame?: string;
      }
    | undefined;
  const retryOfRepId =
    uploadMeta.retryOfRepId != null ? String(uploadMeta.retryOfRepId) : null;

  // Determine if a comparison rep is available (retried rep, or another rep in same session)
  let hasComparisonRep = Boolean(retryOfRepId);
  if (!hasComparisonRep) {
    const { data: others } = await supabase
      .from("rep_captures")
      .select("id")
      .eq("session_id", capture.session_id)
      .eq("athlete_id", user.id)
      .in("analysis_status", ["completed", "published", "needs_review", "graded"])
      .neq("id", repId)
      .limit(1);
    hasComparisonRep = (others ?? []).length > 0;
  }

  const publishedToAthlete = bundle.analysis.published_to_athlete;
  const leakClassification =
    (result.leakClassification as RepResultData["leakClassification"]) ?? null;
  const insufficient =
    result.adapterId === "insufficient-data-v1" ||
    result.metricScores.length === 0 ||
    leakClassification?.kind === "ungraded";

  const base: RepResultData = {
    repId: capture.id,
    sessionId: capture.session_id,
    movementId: capture.movement_id,
    capturedAt: capture.captured_at,
    source: (uploadMeta.source as "record" | "upload" | "model_only") ?? "upload",
    cameraAngle: capture.camera_angle,
    retryOfRepId,
    totalScore: result.totalScore,
    qualityScore: result.qualityScore,
    confidenceScore: result.confidenceScore,
    confidenceLevel: result.confidenceRating.level,
    confidenceKnown,
    confidenceReasons: confidenceKnown ? result.confidenceRating.reasons : [],
    requiresReview: result.confidenceRating.requiresReview,
    publishedToAthlete,
    band: result.band,
    primaryFaultName: result.primaryFault?.name ?? null,
    primaryFaultSeverity: result.primaryFault?.severity ?? null,
    primaryFaultObservation: result.primaryFault?.observation ?? null,
    primaryFaultId: result.primaryFault?.faultId ?? null,
    primaryCueText: result.primaryCue?.athleteCue ?? null,
    primaryCueCoachNote: result.primaryCue?.coachNote ?? null,
    nextAction: result.nextAction ?? null,
    leakClassification,
    resultProvenance: insufficient
      ? "insufficient_data"
      : "automated",
    metricScores: result.metricScores.map((m) => ({
      metricId: m.metricId,
      label: m.label,
      score: m.score,
      confidenceScore: m.confidenceScore,
      band: m.band,
      weight: m.weight,
    })),
    detectedFaults: result.detectedFaults.map((f) => ({
      faultId: f.faultId,
      name: f.name,
      severity: f.severity,
      impactScore: f.impactScore,
      observation: f.observation,
    })),
    recommendedCues: result.recommendedCues.map((c) => ({
      cueId: c.cueId,
      athleteCue: c.athleteCue,
      coachNote: c.coachNote,
      priority: c.priority,
    })),
    analyzedAt: result.analyzedAt,
    hasComparisonRep,
    coachReviewNote: null,
    videoGrading: videoGradingFromScoreBreakdown(bundle.analysis.score_breakdown),
    captureTag: capture.capture_tag ?? null,
    captureManifest: (capture.capture_manifest ?? {}) as Record<string, unknown>,
    challengeAttemptId: capture.challenge_attempt_id ?? null,
    gameModeId: trainingGame?.gameModeId ?? null,
    challengeId: trainingGame?.challengeId ?? null,
    gameAttemptId: trainingGame?.attemptId ?? null,
    arenaGame:
      typeof trainingGame?.arenaGame === "string" &&
      isArenaCameraGameSlug(trainingGame.arenaGame)
        ? trainingGame.arenaGame
        : null,
    hasStoredVideo: Boolean(capture.video_path && capture.storage_bucket),
  };

  if (publishedToAthlete) {
    const { data: coachReviewRow } = await supabase
      .from("coach_reviews")
      .select(
        "corrected_score, corrected_fault_id, corrected_cue_id, notes, review_payload"
      )
      .eq("rep_analysis_id", bundle.analysis.id)
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return mergePublishedCoachReviewIntoRepResult(
      base,
      capture.movement_id as MovementId,
      publishedToAthlete,
      coachReviewRow
    );
  }

  return base;
}

/**
 * Unified game-consumable score contract for any rep state.
 * Returns a processing/failure snapshot until grading completes, then emits the
 * full normalized TrainingGameScore payload.
 */
export async function getTrainingGameScoreForAthleteAction(
  repId: string
): Promise<TrainingGameScore | null> {
  const { user } = await getAuthenticatedUser();
  const result = await getRepResultForAthleteAction(repId);
  if (result) {
    return adaptRepResultToTrainingGameScore(user.id, result);
  }

  const capture = await getRepCaptureForAthleteAction(repId);
  if (!capture) return null;

  return adaptRepCaptureSnapshotToTrainingGameScore(user.id, capture);
}

// ─── Rep comparison ───────────────────────────────────────────────────────────

export interface RepMetricDelta {
  label: string;
  before: number;
  after: number;
  delta: number;
}

export interface RepComparisonData {
  current: {
    repId: string;
    sessionId: string;
    movementId: string;
    totalScore: number;
    confidenceScore: number;
    primaryFaultName: string | null;
    primaryCueText: string | null;
  };
  previous: {
    repId: string;
    totalScore: number;
    primaryFaultName: string | null;
    primaryCueText: string | null;
  };
  deltaScore: number;
  improved: boolean;
  improvedMetrics: RepMetricDelta[];
  slippedMetrics: RepMetricDelta[];
}

/**
 * Resolves the "current" rep and finds the best available "previous" rep for
 * comparison in this priority order:
 *   1. The rep that was explicitly retried (retryOfRepId in upload_metadata)
 *   2. The most-recent completed rep in the same session
 *   3. The most-recent completed rep for the same movement (cross-session)
 *
 * Returns null when no previous rep can be found.
 */
export async function getRepComparisonForAthleteAction(
  repId: string
): Promise<RepComparisonData | null> {
  const { user, supabase } = await getAuthenticatedUser();

  const { data: currentCapture } = await supabase
    .from("rep_captures")
    .select("*")
    .eq("id", repId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (!currentCapture) return null;

  const currentBundle = await getRepAnalysisBundle(supabase, repId);
  if (!currentBundle) return null;

  const currentResult = reconstructScoringResultFromBundle(
    currentBundle.analysis,
    currentBundle.metrics,
    currentBundle.faults,
    currentBundle.cues
  );

  const uploadMeta = (currentCapture.upload_metadata ?? {}) as Record<string, unknown>;
  const retryOfRepId =
    uploadMeta.retryOfRepId != null ? String(uploadMeta.retryOfRepId) : null;

  // Resolve previous rep ID
  let previousRepId: string | null = retryOfRepId;

  if (!previousRepId) {
    const { data: sameSession } = await supabase
      .from("rep_captures")
      .select("id")
      .eq("session_id", currentCapture.session_id)
      .eq("athlete_id", user.id)
      .in("analysis_status", ["completed", "published", "needs_review", "graded"])
      .neq("id", repId)
      .order("captured_at", { ascending: false })
      .limit(1);
    previousRepId = sameSession?.[0]?.id ?? null;
  }

  if (!previousRepId) {
    const { data: sameMovement } = await supabase
      .from("rep_captures")
      .select("id")
      .eq("movement_id", currentCapture.movement_id)
      .eq("athlete_id", user.id)
      .in("analysis_status", ["completed", "published", "needs_review", "graded"])
      .neq("id", repId)
      .order("captured_at", { ascending: false })
      .limit(1);
    previousRepId = sameMovement?.[0]?.id ?? null;
  }

  if (!previousRepId) return null;

  const previousBundle = await getRepAnalysisBundle(supabase, previousRepId);
  if (!previousBundle) return null;

  const previousResult = reconstructScoringResultFromBundle(
    previousBundle.analysis,
    previousBundle.metrics,
    previousBundle.faults,
    previousBundle.cues
  );

  // Compute per-metric deltas
  const prevScoreByMetric = new Map(
    previousResult.metricScores.map((m) => [m.metricId, m.score])
  );
  const improvedMetrics: RepMetricDelta[] = [];
  const slippedMetrics: RepMetricDelta[] = [];

  for (const m of currentResult.metricScores) {
    const before = prevScoreByMetric.get(m.metricId);
    if (before === undefined) continue;
    const delta = m.score - before;
    const entry: RepMetricDelta = { label: m.label, before, after: m.score, delta };
    if (delta > 0) improvedMetrics.push(entry);
    else if (delta < 0) slippedMetrics.push(entry);
  }

  improvedMetrics.sort((a, b) => b.delta - a.delta);
  slippedMetrics.sort((a, b) => a.delta - b.delta);

  const deltaScore = currentResult.totalScore - previousResult.totalScore;

  return {
    current: {
      repId: currentCapture.id,
      sessionId: currentCapture.session_id,
      movementId: currentCapture.movement_id,
      totalScore: currentResult.totalScore,
      confidenceScore: currentResult.confidenceScore,
      primaryFaultName: currentResult.primaryFault?.name ?? null,
      primaryCueText: currentResult.primaryCue?.athleteCue ?? null,
    },
    previous: {
      repId: previousRepId,
      totalScore: previousResult.totalScore,
      primaryFaultName: previousResult.primaryFault?.name ?? null,
      primaryCueText: previousResult.primaryCue?.athleteCue ?? null,
    },
    deltaScore,
    improved: deltaScore >= 0,
    improvedMetrics,
    slippedMetrics,
  };
}

// ─── Session summary ──────────────────────────────────────────────────────────

export interface SessionRepSummary {
  repId: string;
  capturedAt: string;
  totalScore: number;
  band: string;
  primaryCueText: string | null;
  confidenceLevel: "high" | "medium" | "low";
  hasStoredVideo: boolean;
}

export interface SessionSummaryData {
  sessionId: string;
  movementId: string;
  startedAt: string;
  finishedAt: string | null;
  isActive: boolean;
  reps: SessionRepSummary[];
  repCount: number;
  bestScore: number;
  avgScore: number;
  lowConfidenceCount: number;
  sessionScore: {
    overall: number;
    best: number;
    avg: number;
    consistency: number | null;
  } | null;
}

type JsonObj = Record<string, unknown>;

/**
 * Loads a session summary for the authenticated athlete — session metadata,
 * a scored rep list, and the computed session score row if available.
 *
 * Does NOT call finishSessionAction; the caller (RealSessionScreen) handles
 * that when isActive is true so this function remains idempotent.
 */
export async function getSessionSummaryForAthleteAction(
  sessionId: string
): Promise<SessionSummaryData | null> {
  const { user, supabase } = await getAuthenticatedUser();

  const { data: session } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (!session) return null;

  // Load scored rep captures for this session
  const { data: captureRows } = await supabase
    .from("rep_captures")
    .select("*")
    .eq("session_id", sessionId)
    .eq("athlete_id", user.id)
    .in("analysis_status", ["completed", "published", "needs_review", "graded"])
    .order("captured_at", { ascending: true });

  const captures = captureRows ?? [];
  const captureIds = captures.map((c) => c.id);

  // Load rep analyses with id for primary cue lookup
  const analysesWithId = captureIds.length
    ? (
        await supabase
          .from("rep_analyses")
          .select("id, rep_capture_id, primary_score, rep_band, confidence_summary, score_breakdown")
          .in("rep_capture_id", captureIds)
      ).data ?? []
    : [];

  const analysisIdList = analysesWithId.map((a) => a.id);
  const primaryCues = analysisIdList.length
    ? (
        await supabase
          .from("recommended_cues")
          .select("rep_analysis_id, cue_id, rationale")
          .in("rep_analysis_id", analysisIdList)
          .eq("is_primary", true)
      ).data ?? []
    : [];

  // Build lookup maps
  const analysisByCapture = new Map(
    analysesWithId.map((a) => [a.rep_capture_id, a])
  );
  const cueByCaptureViaAnalysis = new Map<string, string>();
  for (const cue of primaryCues) {
    const analysisRow = analysesWithId.find((a) => a.id === cue.rep_analysis_id);
    if (analysisRow) {
      cueByCaptureViaAnalysis.set(analysisRow.rep_capture_id, cue.cue_id);
    }
  }

  // Import CUE_LIBRARY dynamically to resolve cue text
  const { CUE_LIBRARY } = await import("@/modules/cues/library");

  // Build rep summaries
  const reps: SessionRepSummary[] = [];
  for (const capture of captures) {
    const analysis = analysisByCapture.get(capture.id);
    if (!analysis) continue;

    const confSum = (analysis.confidence_summary ?? {}) as JsonObj;
    const scoreBd = (analysis.score_breakdown ?? {}) as JsonObj;
    const totalScore = analysis.primary_score ?? Number(scoreBd.totalScore) ?? 0;
    const confidenceLevel = (confSum.level as "high" | "medium" | "low") ?? "medium";
    const band = fromRepBand(
      (scoreBd.band as string) ?? analysis.rep_band
    );

    // Resolve primary cue text from library
    const cueId = cueByCaptureViaAnalysis.get(capture.id);
    const movementId = capture.movement_id as MovementId;
    const cueDef = cueId
      ? (CUE_LIBRARY[movementId] ?? []).find((c) => c.id === cueId)
      : null;
    const primaryCueText = cueDef?.athleteCue ?? null;

    reps.push({
      repId: capture.id,
      capturedAt: capture.captured_at,
      totalScore,
      band,
      primaryCueText,
      confidenceLevel,
      hasStoredVideo: Boolean(capture.video_path && capture.storage_bucket),
    });
  }

  const scores = reps.map((r) => r.totalScore);
  const bestScore = scores.length ? Math.max(...scores) : 0;
  const avgScore = scores.length
    ? Math.round(scores.reduce((s, v) => s + v, 0) / scores.length)
    : 0;
  const lowConfidenceCount = reps.filter((r) => r.confidenceLevel === "low").length;

  // Load session score row if it exists
  const { data: sessionScoreRow } = await supabase
    .from("session_scores")
    .select("overall_score, average_score, score_breakdown")
    .eq("session_id", sessionId)
    .maybeSingle();

  let sessionScore: SessionSummaryData["sessionScore"] = null;
  if (sessionScoreRow) {
    const bd = (sessionScoreRow.score_breakdown ?? {}) as JsonObj;
    sessionScore = {
      overall: sessionScoreRow.overall_score ?? 0,
      best: Number(bd.bestScore) || bestScore,
      avg: sessionScoreRow.average_score ?? avgScore,
      consistency: bd.consistencyScore != null ? Number(bd.consistencyScore) : null,
    };
  }

  return {
    sessionId: session.id,
    movementId: session.movement_id,
    startedAt: session.started_at ?? session.created_at,
    finishedAt: session.ended_at,
    isActive: session.status === "active",
    reps,
    repCount: reps.length,
    bestScore,
    avgScore,
    lowConfidenceCount,
    sessionScore,
  };
}

// ─── Achievements (private helper) ───────────────────────────────────────────

async function grantSessionAchievementsAction(
  athleteId: string,
  sessionId: string,
  sessionScore: ReturnType<typeof calculateSessionScore>,
  supabase: Awaited<ReturnType<typeof getAuthenticatedUser>>["supabase"]
) {
  const existing = await listAthleteAchievements(supabase, athleteId);
  const existingCodes = new Set(existing.map((a) => a.achievement_type));

  const earnedAt = new Date().toISOString();

  // "new-standard" — any personal best
  if (!existingCodes.has("new-standard") || true) {
    // Always eligible — check if this session beat all prior sessions
    const { data: priorScores } = await supabase
      .from("session_scores")
      .select("overall_score")
      .eq("athlete_id", athleteId)
      .eq("movement_id", sessionScore.movementId)
      .neq("session_id", sessionId);

    const priorBest = Math.max(0, ...(priorScores ?? []).map((s) => s.overall_score ?? 0));

    if (sessionScore.totalScore > priorBest) {
      const template = ACHIEVEMENTS.find((a) => a.code === "new-standard");
      if (template) {
        await createAchievement(supabase, {
          athlete_id: athleteId,
          movement_id: sessionScore.movementId,
          achievement_type: "new-standard",
          title: template.title,
          description: template.description,
          artifact: { sessionId, score: sessionScore.totalScore },
          earned_at: earnedAt,
        });
      }
    }
  }

  // "trial-cleared" — score >= trial pass threshold
  const scoringModel = getScoringModel(sessionScore.movementId);
  if (
    sessionScore.bestScore >= scoringModel.trialPassThreshold &&
    !existingCodes.has("trial-cleared")
  ) {
    const template = ACHIEVEMENTS.find((a) => a.code === "trial-cleared");
    if (template) {
      await createAchievement(supabase, {
        athlete_id: athleteId,
        movement_id: sessionScore.movementId,
        achievement_type: "trial-cleared",
        title: template.title,
        description: template.description,
        artifact: { sessionId, score: sessionScore.bestScore },
        earned_at: earnedAt,
      });
    }
  }
}

// ─── Athlete history ──────────────────────────────────────────────────────────

function normalizeLoadInput(input: unknown): LoadInput {
  if (!input || typeof input !== "object") {
    return { value: null, unit: null, isBodyweight: false, notes: null };
  }
  const row = input as Record<string, unknown>;
  const maybeValue =
    typeof row.value === "number" && Number.isFinite(row.value)
      ? Number(row.value)
      : null;
  const maybeUnit = row.unit === "lb" || row.unit === "kg" ? row.unit : null;
  const isBodyweight = row.isBodyweight === true;
  const maybeNotes =
    typeof row.notes === "string" && row.notes.trim().length > 0
      ? row.notes.trim()
      : null;
  return {
    value: isBodyweight ? null : maybeValue,
    unit: isBodyweight ? null : maybeUnit,
    isBodyweight,
    notes: maybeNotes,
  };
}

export interface AthleteHistoryItem {
  repId: string;
  sessionId: string;
  movementId: string;
  exerciseType: ExerciseTypeId;
  capturedAt: string;
  analysisStatus: AnalysisStatus;
  analysisSource: string;
  /**
   * Null until an analysis actually produced a score. Captures that are still
   * uploading, processing, or that failed have no score — callers must render
   * the status instead of a number so a pending rep never reads as a graded 0.
   */
  movementScore: number | null;
  movementScoreLabel: string | null;
  /** Persisted analysis confidence, or null when it was never stored. */
  confidenceLevel: ConfidenceLevel | null;
  /** True when the analysis was routed to a coach for sign-off. */
  requiresCoachReview: boolean;
  /** True once a coach signed off a rep that needed review. */
  coachReviewed: boolean;
  topIssue: string | null;
  velocityAvgMps: number | null;
  loadLabel: string | null;
  coachingSummary: string | null;
  coachingTopPriority: string | null;
  coachingNextSessionFocus: string | null;
  hasStoredVideo: boolean;
}

export async function listAthleteHistoryAction(
  limit = 120
): Promise<AthleteHistoryItem[]> {
  const { user, supabase } = await getAuthenticatedUser();
  const maxRows = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 400) : 120;

  const { data: captures } = await supabase
    .from("rep_captures")
    .select(
      "id, session_id, movement_id, captured_at, analysis_status, upload_metadata, video_path, storage_bucket"
    )
    .eq("athlete_id", user.id)
    .order("captured_at", { ascending: false })
    .limit(maxRows);

  if (!captures || captures.length === 0) {
    return [];
  }

  const captureIds = captures.map((capture) => capture.id);
  const { data: analyses } = await supabase
    .from("rep_analyses")
    .select(
      "rep_capture_id, primary_score, analyzed_at, raw_output, confidence_summary, manual_review_required, published_to_athlete"
    )
    .in("rep_capture_id", captureIds);

  const analysisByCapture = new Map(
    (analyses ?? []).map((analysis) => [analysis.rep_capture_id, analysis])
  );

  return captures.map((capture) => {
    const uploadMeta = (capture.upload_metadata ?? {}) as Record<string, unknown>;
    const analysis = analysisByCapture.get(capture.id);
    const rawOutput = (analysis?.raw_output ?? {}) as Record<string, unknown>;
    const movementScoreObject =
      typeof rawOutput.movementScore === "object" && rawOutput.movementScore !== null
        ? (rawOutput.movementScore as Record<string, unknown>)
        : null;
    const feedbackItems = Array.isArray(rawOutput.feedbackItems)
      ? (rawOutput.feedbackItems as Array<Record<string, unknown>>)
      : [];
    const velocityMetrics = getVelocityMetricsFromRawOutput(rawOutput);
    const velocityAvgMps = velocityMetrics?.avgConcentricMps ?? null;
    const loadInput = normalizeLoadInput(uploadMeta.loadInput ?? rawOutput.loadInput);
    const loadLabel = loadInput.isBodyweight
      ? "Bodyweight"
      : loadInput.value != null && loadInput.unit
        ? `${loadInput.value} ${loadInput.unit}`
        : null;
    const exerciseType = normalizeExerciseType(uploadMeta.exerciseType, capture.movement_id);
    const storedScore =
      movementScoreObject && typeof movementScoreObject.total === "number"
        ? Number(movementScoreObject.total)
        : typeof analysis?.primary_score === "number"
          ? Number(analysis.primary_score)
          : null;
    // A capture with no analysis row (uploading / processing / failed) has no
    // score at all — never coerce that absence into a numeric 0.
    const movementScore =
      storedScore != null && Number.isFinite(storedScore) ? storedScore : null;
    const movementScoreLabel =
      movementScoreObject && typeof movementScoreObject.label === "string"
        ? String(movementScoreObject.label)
        : movementScore != null
          ? deriveMovementScoreLabel(movementScore)
          : null;
    const confidenceLevel = isStoredConfidenceSummaryComplete(analysis?.confidence_summary)
      ? ((analysis!.confidence_summary as { level: ConfidenceLevel }).level ?? null)
      : null;
    const requiresCoachReview =
      analysis?.manual_review_required === true ||
      capture.analysis_status === "needs_review";
    const topIssue =
      feedbackItems.length > 0 && typeof feedbackItems[0].issueTitle === "string"
        ? String(feedbackItems[0].issueTitle)
        : null;
    const coachingNote = normalizeCoachingNote({
      persisted: rawOutput.coachingNote,
      exerciseType,
      movementScore: movementScore ?? 0,
      movementScoreLabel: movementScoreLabel ?? "",
      feedbackItems: feedbackItems
        .filter(
          (item): item is { issueTitle: string; correctionCue: string; severity: "low" | "medium" | "high" } =>
            typeof item.issueTitle === "string" &&
            typeof item.correctionCue === "string" &&
            (item.severity === "low" || item.severity === "medium" || item.severity === "high")
        )
        .map((item) => ({
          issueTitle: item.issueTitle,
          correctionCue: item.correctionCue,
          severity: item.severity,
        })),
      topIssue,
      velocityMetrics,
      loadInput,
      previousHistorySummary: null,
    });

    return {
      repId: capture.id,
      sessionId: capture.session_id,
      movementId: capture.movement_id,
      exerciseType,
      capturedAt: analysis?.analyzed_at ?? capture.captured_at,
      analysisStatus: capture.analysis_status,
      analysisSource:
        typeof rawOutput.analysisSource === "string" ? rawOutput.analysisSource : "heuristic",
      movementScore,
      movementScoreLabel,
      confidenceLevel,
      requiresCoachReview,
      coachReviewed: requiresCoachReview && analysis?.published_to_athlete === true,
      topIssue,
      velocityAvgMps,
      loadLabel,
      // Coaching guidance is derived from a score, so it only means anything
      // once a real analysis exists.
      coachingSummary: movementScore != null ? coachingNote.summary : null,
      coachingTopPriority: movementScore != null ? coachingNote.topPriority : null,
      coachingNextSessionFocus:
        movementScore != null ? coachingNote.nextSessionFocus : null,
      hasStoredVideo: Boolean(capture.video_path && capture.storage_bucket),
    };
  });
}

// ─── Challenge attempts ────────────────────────────────────────────────────────

export interface SubmitChallengeAttemptInput {
  repAnalysisId?: string | null;
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore?: number | null;
  velocityAvgMps?: number | null;
  fatigueDropPercent?: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  rawOutput?: Record<string, unknown>;
}

export interface ChallengeAttemptDto {
  id: string;
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore: number | null;
  velocityAvgMps: number | null;
  fatigueDropPercent: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  rawOutput: Record<string, unknown>;
  createdAt: string;
}

export interface PersonalLeaderboardEntryDto {
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  bestRhythmScore: number | null;
  bestTempoAccuracy: number | null;
  bestMovementScore: number | null;
  attemptCount: number;
  lastAttemptedAt: string;
  bestSource: ChallengeAttemptSource;
}

export interface MusicTrackDto {
  id: string;
  createdBy: string | null;
  provider: MusicTrackRecord["provider"];
  providerTrackId: string | null;
  title: string;
  artist: string | null;
  bpm: number | null;
  durationMs: number | null;
  artworkUrl: string | null;
  embedUrl: string | null;
  externalUrl: string | null;
  playbackType: MusicTrackRecord["playback_type"];
  rightsStatus: MusicTrackRecord["rights_status"];
  movementTags: string[];
  moodTags: string[];
  visibility: MusicTrackRecord["visibility"];
  isAppPreset: boolean;
}

function mapMusicTrackRecord(row: MusicTrackRecord): MusicTrackDto {
  return {
    id: row.id,
    createdBy: row.created_by,
    provider: row.provider,
    providerTrackId: row.provider_track_id,
    title: row.title,
    artist: row.artist,
    bpm: row.bpm,
    durationMs: row.duration_ms,
    artworkUrl: row.artwork_url,
    embedUrl: row.embed_url,
    externalUrl: row.external_url,
    playbackType: row.playback_type,
    rightsStatus: row.rights_status,
    movementTags: row.movement_tags ?? [],
    moodTags: row.mood_tags ?? [],
    visibility: row.visibility,
    isAppPreset: row.is_app_preset,
  };
}

export type CreateManualMusicTrackPayload = {
  title: string;
  artist?: string | null;
  bpm?: number | null;
  movementTags?: string[];
  moodTags?: string[];
};

export async function createManualMusicTrackAction(
  input: CreateManualMusicTrackPayload
): Promise<{ ok: true; track: MusicTrackDto } | { ok: false; error: string }> {
  try {
    const { user, supabase } = await getAuthenticatedUser();
    const normalized = normalizeManualMusicTrackForm({
      title: input.title,
      artist: input.artist,
      bpm: input.bpm ?? null,
      movementTags: input.movementTags,
      moodTags: input.moodTags,
    });
    if (normalized.provider !== "manual" || normalized.visibility !== "private") {
      return { ok: false, error: "Only private manual tracks are allowed in this phase." };
    }
    const row = await createMusicTrack(supabase, user.id, normalized);
    return { ok: true, track: mapMusicTrackRecord(row) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to create music track.",
    };
  }
}

export async function uploadMp3MusicTrackAction(
  formData: FormData
): Promise<{ ok: true; track: MusicTrackDto } | { ok: false; error: string }> {
  try {
    const { user, supabase } = await getAuthenticatedUser();
    const title = String(formData.get("title") ?? "").trim();
    const artistRaw = formData.get("artist");
    const artist =
      artistRaw == null || String(artistRaw).trim() === ""
        ? null
        : String(artistRaw).trim().slice(0, 500);
    const bpmRaw = String(formData.get("bpm") ?? "").trim();
    let bpm: number | null = null;
    if (bpmRaw !== "") {
      const parsed = Number.parseFloat(bpmRaw);
      if (!Number.isFinite(parsed)) {
        return { ok: false, error: "Invalid BPM." };
      }
      bpm = parsed;
    }
    const rights = formData.get("rightsAcknowledged");
    const rightsOk =
      rights === "true" || rights === "on" || rights === "1";
    if (!rightsOk) {
      return {
        ok: false,
        error: "Confirm that you have the right to use this audio for your training.",
      };
    }
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, error: "Choose an MP3 file to upload." };
    }
    const row = await uploadMp3MusicTrackForAthlete(supabase, user.id, {
      file,
      title,
      artist,
      bpm,
    });
    return { ok: true, track: mapMusicTrackRecord(row) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to upload music track.",
    };
  }
}

const SIGNED_PLAYBACK_TTL_SECONDS = 60;

/**
 * Athlete-owned private rep video playback probe. Authorizes and mints, but
 * intentionally omits the signed URL from the return surface (for tests/logs).
 * Prefer getAthleteRepVideoPlaybackAction for the browser player.
 */
export async function getAthleteRepVideoUrlAction(
  repCaptureId: string
): Promise<
  | { ok: true; expiresInSeconds: number; hasUrl: true }
  | { ok: false; reason: string }
> {
  const full = await getAthleteRepVideoPlaybackAction(repCaptureId);
  if (!full.ok) {
    return { ok: false, reason: full.reason };
  }
  // Never return or log the URL from this probe helper.
  void full.signedUrl;
  return {
    ok: true,
    expiresInSeconds: full.expiresInSeconds,
    hasUrl: true,
  };
}

/**
 * Full athlete playback helper returning the signed URL to the browser player only.
 * Never log the returned URL. Responses are user-specific — do not CDN-cache.
 */
export async function getAthleteRepVideoPlaybackAction(
  repCaptureId: string
): Promise<
  | { ok: true; signedUrl: string; expiresInSeconds: number }
  | { ok: false; reason: string }
> {
  const auth = await tryAthleteAuth();
  if (!auth.success) {
    logPlaybackDiagnostic("playback_request_denied", {
      reason: "unauthenticated",
      role: "athlete",
    });
    return { ok: false, reason: "unauthenticated" };
  }

  const { user, supabase } = auth.data;
  const limit = checkRateLimit(`athlete:${user.id}`, RATE_LIMITS.playback);
  if (!limit.allowed) {
    logPlaybackDiagnostic("playback_request_denied", {
      reason: "rate_limited",
      role: "athlete",
    });
    return { ok: false, reason: "rate_limited" };
  }

  const decision = await authorizeAthleteRepVideoPlayback(
    supabase,
    user.id,
    repCaptureId
  );
  if (!decision.allowed) {
    if (decision.reason === "missing_video") {
      logPlaybackDiagnostic("playback_asset_missing", { role: "athlete" });
    } else {
      logPlaybackDiagnostic("playback_request_denied", {
        reason: decision.reason,
        role: "athlete",
      });
    }
    return { ok: false, reason: decision.reason };
  }

  const minted = await mintAuthorizedRepVideoSignedUrl(supabase, decision);
  if (!minted) {
    logPlaybackDiagnostic("playback_failed", {
      reason: "storage_error",
      role: "athlete",
    });
    return { ok: false, reason: "storage_error" };
  }

  logPlaybackDiagnostic("playback_request_succeeded", { role: "athlete" });
  return {
    ok: true,
    signedUrl: minted.signedUrl,
    expiresInSeconds: minted.expiresInSeconds || REP_VIDEO_SIGNED_URL_TTL_SECONDS,
  };
}

/**
 * Vanta Vision replay (V2, behind FLAGS.v2MotionCapture): the authorized signed video
 * URL plus the pose samples saved beside it. Same ownership check and rate limit as
 * playback. Never log the URL or the samples. Responses are user-specific.
 */
export async function getAthleteRepVisionAction(
  repCaptureId: string
): Promise<
  | { ok: true; signedUrl: string; expiresInSeconds: number; poseFrames: LandmarkFrame[] | null }
  | { ok: false; reason: string }
> {
  if (!FLAGS.v2MotionCapture) return { ok: false, reason: "unsupported" };
  const auth = await tryAthleteAuth();
  if (!auth.success) return { ok: false, reason: "unauthenticated" };
  const { user, supabase } = auth.data;
  const limit = checkRateLimit(`athlete:${user.id}`, RATE_LIMITS.playback);
  if (!limit.allowed) return { ok: false, reason: "rate_limited" };
  const decision = await authorizeAthleteRepVideoPlayback(supabase, user.id, repCaptureId);
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const minted = await mintAuthorizedRepVideoSignedUrl(supabase, decision);
  if (!minted) return { ok: false, reason: "storage_error" };
  const poseFrames = await loadAuthorizedPoseSamples(supabase, decision);
  return { ok: true, signedUrl: minted.signedUrl, expiresInSeconds: minted.expiresInSeconds || REP_VIDEO_SIGNED_URL_TTL_SECONDS, poseFrames };
}

/**
 * The athlete's own comparable attempts for choosing a Vanta Ghost reference
 * (Phase 5, behind the V2 flag). Read-only.
 */
export async function listAthleteGhostCandidatesAction(
  repCaptureId: string
): Promise<{ ok: true; list: GhostCandidateList } | { ok: false; reason: string }> {
  if (!FLAGS.v2MotionCapture) return { ok: false, reason: "unsupported" };
  const auth = await tryAthleteAuth();
  if (!auth.success) return { ok: false, reason: "unauthenticated" };
  const { user, supabase } = auth.data;
  const decision = await authorizeAthleteRepVideoPlayback(supabase, user.id, repCaptureId);
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const list = await loadGhostCandidates(supabase, repCaptureId);
  return list ? { ok: true, list } : { ok: false, reason: "not_found" };
}

export async function getMusicTrackSignedPlaybackUrlAction(
  trackId: string
): Promise<
  | { ok: true; signedUrl: string; expiresInSeconds: number }
  | { ok: false; error: string }
> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const row = await getMusicTrackById(supabase, trackId);
    if (!row) {
      return { ok: false, error: "Track not found." };
    }
    if (row.provider !== "uploaded_mp3" || !row.storage_path) {
      return { ok: false, error: "Playback is not available for this track." };
    }
    const signedUrl = await createMusicTrackMp3SignedUrl(
      supabase,
      row.storage_path,
      SIGNED_PLAYBACK_TTL_SECONDS
    );
    return { ok: true, signedUrl, expiresInSeconds: SIGNED_PLAYBACK_TTL_SECONDS };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to create playback link.",
    };
  }
}

export async function listMyMusicTracksAction(): Promise<MusicTrackDto[]> {
  const { user, supabase } = await getAuthenticatedUser();
  const rows = await listMyMusicTracks(supabase, user.id);
  return rows.map(mapMusicTrackRecord);
}

export async function listAppPresetMusicTracksAction(): Promise<MusicTrackDto[]> {
  const { supabase } = await getAuthenticatedUser();
  const rows = await listAppPresetTracks(supabase);
  return rows.map(mapMusicTrackRecord);
}

export async function deleteMyMusicTrackAction(
  trackId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { user, supabase } = await getAuthenticatedUser();
    const row = await getMusicTrackById(supabase, trackId);
    if (!row) {
      return { ok: false, error: "Track not found." };
    }
    if (row.is_app_preset) {
      return { ok: false, error: "Cannot delete app preset tracks." };
    }
    if (row.created_by !== user.id) {
      return { ok: false, error: "You can only delete your own tracks." };
    }
    await removeUploadedMp3ObjectIfPresent(supabase, row);
    await deleteMusicTrack(supabase, trackId);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to delete track.",
    };
  }
}

export async function getSoundCloudMusicBankStatusAction(): Promise<SoundCloudReadiness> {
  return getSoundCloudReadiness();
}

export type SearchSoundCloudTracksActionResult =
  | { ok: true; tracks: SoundCloudTrackSearchResult[] }
  | { ok: false; error: string; code?: string };

export async function searchSoundCloudTracksAction(
  query: string
): Promise<SearchSoundCloudTracksActionResult> {
  try {
    await getAuthenticatedUser();
    const out = await searchSoundCloudTracks(query);
    if (!out.ok) {
      return { ok: false, error: out.message, code: out.code };
    }
    return { ok: true, tracks: out.tracks };
  } catch {
    return { ok: false, error: "Unable to search SoundCloud." };
  }
}

export type ImportSoundCloudTrackActionInput =
  | {
      source: "search";
      result: SoundCloudTrackSearchResult;
      bpm: number | null;
      playbackMode: SoundCloudPlaybackMode;
    }
  | {
      source: "url";
      trackUrl: string;
      bpm: number | null;
      playbackMode: SoundCloudPlaybackMode;
    };

function parseOptionalMusicBankBpm(bpm: number | null): number | null {
  if (bpm == null) return null;
  if (!Number.isFinite(bpm)) {
    throw new Error("Invalid BPM.");
  }
  if (bpm < BPM_MIN || bpm > BPM_MAX) {
    throw new Error(`BPM must be between ${BPM_MIN} and ${BPM_MAX}.`);
  }
  return Math.round(bpm * 10) / 10;
}

function parseSpotifyImportManualBpm(
  bpm: number | null,
  extremeConfirmed: boolean
): number | null {
  if (bpm == null) return null;
  if (!Number.isFinite(bpm)) {
    throw new Error("Invalid BPM.");
  }
  if (bpm < BPM_MIN || bpm > BPM_MAX) {
    throw new Error(`BPM must be between ${BPM_MIN} and ${BPM_MAX}.`);
  }
  const rounded = Math.round(bpm * 10) / 10;
  const outsideTrusted = rounded < BPM_TRUSTED_MIN || rounded > BPM_TRUSTED_MAX;
  if (outsideTrusted && !extremeConfirmed) {
    throw new Error(
      `BPM ${rounded} is outside the typical training range (${BPM_TRUSTED_MIN}–${BPM_TRUSTED_MAX}). Confirm below to proceed.`
    );
  }
  return rounded;
}

export async function importSoundCloudTrackAction(
  input: ImportSoundCloudTrackActionInput
): Promise<
  { ok: true; track: MusicTrackDto } | { ok: false; error: string; code?: string }
> {
  try {
    const { user, supabase } = await getAuthenticatedUser();
    const bpm = parseOptionalMusicBankBpm(input.bpm);

    let resolved: SoundCloudTrackSearchResult;
    if (input.source === "url") {
      const r = await resolveSoundCloudPermalink(input.trackUrl);
      if (!r.ok) {
        return { ok: false, error: r.message, code: r.code };
      }
      resolved = r.tracks[0]!;
    } else {
      resolved = input.result;
    }

    const normalized = importSoundCloudTrack({
      providerTrackId: resolved.providerTrackId,
      title: resolved.title,
      artist: resolved.artist,
      permalinkUrl: resolved.permalinkUrl,
      artworkUrl: resolved.artworkUrl,
      durationMs: resolved.durationMs,
      bpm,
      playbackMode: input.playbackMode,
    });

    if (normalized.provider !== "soundcloud") {
      return { ok: false, error: "Invalid import payload." };
    }
    if (normalized.previewUrl != null) {
      return { ok: false, error: "Invalid track payload." };
    }

    const row = await createMusicTrack(supabase, user.id, normalized);

    if (row.preview_url) {
      return { ok: false, error: "Import blocked: unexpected preview URL." };
    }

    return { ok: true, track: mapMusicTrackRecord(row) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to import SoundCloud track.",
    };
  }
}

export async function getSpotifyMusicBankStatusAction(): Promise<SpotifyReadiness> {
  return getSpotifyReadiness();
}

export type SearchSpotifyTracksActionResult = ApiResult<{
  tracks: SpotifyTrackSearchResult[];
  /** True when BPM enrichment failed but track search succeeded. */
  bpmLookupDegraded?: boolean;
}>;

export async function searchSpotifyTracksAction(
  query: string
): Promise<SearchSpotifyTracksActionResult> {
  const auth = await tryAthleteAuth();
  if (!auth.success) return auth;

  const { user } = auth.data;

  const out = await searchSpotifyTracks(query);
  if (!out.ok) {
    const code = out.code === "not_configured" ? "SPOTIFY_AUTH_FAILED" : "SPOTIFY_SEARCH_FAILED";
    logServerFailure({
      function: "searchSpotifyTracksAction",
      step: "spotify_search",
      userId: user.id,
      videoId: null,
      errorCode: code,
      message: `spotify search outcome: ${out.code}`,
    });
    return apiFail(code, FRIENDLY_MESSAGES[code]);
  }

  let bpmLookupDegraded = false;
  const cfg = getSpotifyServerConfigOrNull();
  const supabaseAdmin = hasSupabaseServiceRoleEnv()
    ? getSupabaseAdminClient()
    : null;
  try {
    await enrichSpotifySearchResultsWithBpm(out.tracks, { cfg, supabaseAdmin });
  } catch (err) {
    bpmLookupDegraded = true;
    logServerFailure({
      function: "searchSpotifyTracksAction",
      step: "bpm_enrich",
      userId: user.id,
      videoId: null,
      errorCode: "SPOTIFY_BPM_UNAVAILABLE",
      message: "enrichSpotifySearchResultsWithBpm failed",
      internalCause: err,
    });
  }

  return apiOk({
    tracks: out.tracks,
    ...(bpmLookupDegraded ? { bpmLookupDegraded: true as const } : {}),
  });
}

export type ImportSpotifyTrackActionInput = {
  result: SpotifyTrackSearchResult;
  bpm: number | null;
  playbackMode: SpotifyPlaybackMode;
  /** When manual BPM is outside the typical 40–240 training band. */
  bpmExtremeConfirmed?: boolean;
};

export async function importSpotifyTrackAction(
  input: ImportSpotifyTrackActionInput
): Promise<ApiResult<{ track: MusicTrackDto }>> {
  const auth = await tryAthleteAuth();
  if (!auth.success) return auth;

  const { user, supabase } = auth.data;

  try {
    const manualBpm = parseSpotifyImportManualBpm(
      input.bpm,
      input.bpmExtremeConfirmed ?? false
    );
    const autoBpm =
      input.result.bpm != null
        ? parseOptionalMusicBankBpm(input.result.bpm)
        : input.result.tempo != null
          ? parseOptionalMusicBankBpm(input.result.tempo)
          : null;
    const bpm = manualBpm ?? autoBpm;

    const bpmSource: SpotifyBpmSource | null =
      manualBpm != null ? "manual" : input.result.bpmSource ?? null;

    const normalized = importSpotifyTrack({
      providerTrackId: input.result.providerTrackId,
      title: input.result.title,
      artist: input.result.artist,
      externalUrl: input.result.externalUrl,
      artworkUrl: input.result.artworkUrl,
      durationMs: input.result.durationMs,
      bpm,
      playbackMode: input.playbackMode,
      explicit: input.result.explicit,
      popularity: input.result.popularity,
      albumName: input.result.albumName ?? null,
      bpmSource,
    });

    if (normalized.provider !== "spotify") {
      return apiFail("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR);
    }
    if (normalized.previewUrl != null) {
      return apiFail("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR);
    }

    const row = await createMusicTrack(supabase, user.id, normalized);

    if (row.preview_url) {
      return apiFail("VALIDATION_ERROR", "That track couldn’t be imported safely. Pick another.");
    }

    return apiOk({ track: mapMusicTrackRecord(row) });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "import_failed";
    logServerFailure({
      function: "importSpotifyTrackAction",
      step: "import",
      userId: user.id,
      videoId: null,
      errorCode: "VALIDATION_ERROR",
      message: msg,
      internalCause: error,
    });
    const friendly =
      msg === "Invalid BPM." ||
      msg.startsWith("BPM must be between") ||
      msg.includes("outside the typical training range")
        ? msg
        : FRIENDLY_MESSAGES.VALIDATION_ERROR;
    return apiFail("VALIDATION_ERROR", friendly);
  }
}

function mapChallengeAttemptRecord(
  row: Awaited<ReturnType<typeof listChallengeAttemptsForAthlete>>[number]
): ChallengeAttemptDto {
  return {
    id: row.id,
    challengeSlug: row.challenge_slug,
    challengeName: row.challenge_name,
    exerciseType: row.exercise_type,
    targetBpm: row.target_bpm,
    rhythmScore: row.rhythm_score,
    tempoAccuracy: row.tempo_accuracy,
    movementScore: row.movement_score,
    velocityAvgMps: row.velocity_avg_mps,
    fatigueDropPercent: row.fatigue_drop_percent,
    source: row.source,
    confidence: row.confidence,
    rawOutput:
      row.raw_output && typeof row.raw_output === "object"
        ? (row.raw_output as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  };
}

function toAttemptSummary(input: ChallengeAttemptDto): ChallengeAttemptSummary {
  return {
    challengeSlug: input.challengeSlug,
    challengeName: input.challengeName,
    exerciseType: input.exerciseType,
    rhythmScore: input.rhythmScore,
    tempoAccuracy: input.tempoAccuracy,
    movementScore: input.movementScore,
    source: input.source,
    confidence: input.confidence,
    createdAt: input.createdAt,
  };
}

export async function submitChallengeAttemptAction(
  input: SubmitChallengeAttemptInput
): Promise<{ ok: true; attempt: ChallengeAttemptDto } | { ok: false; error: string }> {
  const { user, supabase } = await getAuthenticatedUser();
  const normalized = normalizeChallengeAttempt({
    athleteId: user.id,
    repAnalysisId: input.repAnalysisId ?? null,
    challengeSlug: input.challengeSlug,
    challengeName: input.challengeName,
    exerciseType: input.exerciseType,
    targetBpm: input.targetBpm,
    rhythmScore: input.rhythmScore,
    tempoAccuracy: input.tempoAccuracy,
    movementScore: input.movementScore ?? null,
    velocityAvgMps: input.velocityAvgMps ?? null,
    fatigueDropPercent: input.fatigueDropPercent ?? null,
    source: input.source,
    confidence: input.confidence,
    rawOutput: input.rawOutput ?? {},
  });

  const template = listChallengeTemplates(true).find(
    (row) => row.slug === normalized.challengeSlug && row.isActive
  );
  if (!template) {
    return { ok: false, error: "Challenge template is unavailable." };
  }

  try {
    let repAnalysisId: string | null = null;
    if (normalized.repAnalysisId) {
      const { data: ownedAnalysis } = await supabase
        .from("rep_analyses")
        .select("id")
        .eq("id", normalized.repAnalysisId)
        .eq("athlete_id", user.id)
        .maybeSingle();
      repAnalysisId = ownedAnalysis?.id ?? null;
    }
    // Client-reported scores are practice history only; Arena never accepts them.
    const created = await createChallengeAttempt(getServerScoreWriter(supabase), {
      athlete_id: user.id,
      score_authority: "practice",
      score_status: "finalized",
      rep_analysis_id: repAnalysisId,
      challenge_slug: normalized.challengeSlug,
      challenge_name: normalized.challengeName,
      exercise_type: normalized.exerciseType,
      target_bpm: normalized.targetBpm,
      rhythm_score: normalized.rhythmScore,
      tempo_accuracy: normalized.tempoAccuracy,
      movement_score: normalized.movementScore,
      velocity_avg_mps: normalized.velocityAvgMps,
      fatigue_drop_percent: normalized.fatigueDropPercent,
      source: normalized.source,
      confidence: normalized.confidence,
      raw_output: normalized.rawOutput as Json,
    });
    return { ok: true, attempt: mapChallengeAttemptRecord(created) };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Unable to save challenge attempt.",
    };
  }
}

export async function listPersonalChallengeAttemptsAction(
  limit = 100
): Promise<ChallengeAttemptDto[]> {
  const { user, supabase } = await getAuthenticatedUser();
  const rows = await listChallengeAttemptsForAthlete(supabase, user.id, limit);
  return rows.map(mapChallengeAttemptRecord);
}

export async function listPersonalChallengeLeaderboardAction(): Promise<
  PersonalLeaderboardEntryDto[]
> {
  const attempts = await listPersonalChallengeAttemptsAction(200);
  return buildPersonalLeaderboard(attempts.map(toAttemptSummary));
}

export async function getChallengeReplayBreakdownAction(challengeSlug: string) {
  const attempts = await listPersonalChallengeAttemptsAction(200);
  return getChallengeReplayBreakdown(attempts.map(toAttemptSummary), challengeSlug);
}
