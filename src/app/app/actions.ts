"use server";

/**
 * Athlete App — Server Actions
 *
 * All mutations that persist to Supabase happen here.
 * Called only in production mode (FLAGS.demoMode === false).
 * Demo mode uses in-memory / localStorage state exclusively.
 */

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { getScoringModel } from "@/modules/scoring-models";
import { assignMissionFromRep, evaluateTrialCompletion } from "@/modules/missions";
import { calculateSessionScore, calculateTrendScore } from "@/modules/session-trends";
import {
  createSession,
  updateSession,
  createRepCapture,
  updateRepCapture,
  writeRepAnalysis,
  upsertSessionScore,
  listAthleteSessions,
  getRepAnalysisBundle,
} from "@/lib/supabase/repositories/sessions";
import {
  reconstructScoringResultFromBundle,
  fromRepBand,
} from "@/lib/supabase/repositories/coach-analysis-reconstructor";
import {
  createMission,
  updateMission,
  listAthleteMissions,
  createAchievement,
  listAthleteAchievements,
} from "@/lib/supabase/repositories/missions";
import { mapScoringResultToWritePayload } from "@/lib/supabase/repositories/analysis-mapper";
import { readAthleteStateFromDb } from "@/lib/supabase/repositories/athlete-state-reader";
import { isStoredConfidenceSummaryComplete } from "@/lib/confidence-summary";
import type { DemoAthleteState } from "@/lib/demo-athlete-session";
import { MovementIdSchema, type MovementId } from "@/types/movements";
import type { AnalysisStatus } from "@/lib/supabase/database.types";
import type { AnalysisCameraAngle, MovementScoringResult } from "@/types/analysis";
import type { Mission } from "@/types/missions";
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
import { createMusicTrackMp3SignedUrl } from "@/lib/supabase/storage";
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
import { getSpotifyReadiness, type SpotifyReadiness } from "@/lib/spotify/spotify-config";
import { importSpotifyTrack, searchSpotifyTracks } from "@/lib/spotify/spotify-client";
import type {
  SpotifyPlaybackMode,
  SpotifyTrackSearchResult,
} from "@/lib/spotify/spotify-types";
import { normalizeExerciseType, type ExerciseTypeId } from "@/lib/analysis/exercises";
import { getVelocityMetricsFromRawOutput } from "@/lib/analysis/velocity-provider";
import { normalizeCoachingNote } from "@/lib/coach/coaching-note-normalizer";
import {
  loadAthleteHouzeReporterConfig,
  reportVantaAssessmentToAthleteHouze,
  sourceEnvironment,
} from "@/lib/athlete-houze-reporter";
import type { LoadInput } from "@/types/load-input";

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
  /** Video duration in milliseconds, if known at capture time. */
  durationMs?: number | null;
  /** Camera frame rate (fps), stored in upload_metadata. */
  frameRate?: number | null;
  exerciseType?: ExerciseTypeId;
  loadInput?: LoadInput;
}

export interface CreateRepCaptureResult {
  repCaptureId: string;
  athleteId: string;
  sessionId: string;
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
}

// ─── Private analysis helper ──────────────────────────────────────────────────

type AuthedSupabase = Awaited<ReturnType<typeof getAuthenticatedUser>>["supabase"];

/**
 * Runs the scoring pipeline for an existing rep_captures row and persists the
 * result. Shared by submitRepAction (single-call path) and analyzeRepAction
 * (two-phase upload path).
 */
async function runAnalysisForCaptureId(
  supabase: AuthedSupabase,
  userId: string,
  captureId: string,
  opts: {
    sessionId: string;
    movementId: MovementId;
    cameraAngle: AnalysisCameraAngle;
    retryOfRepId?: string | null;
    requireAthleteHouzeDelivery?: boolean;
  }
): Promise<SubmitRepResult> {
  const { sessionId, movementId, cameraAngle } = opts;

  const sessions = await listAthleteSessions(supabase, userId);
  const priorResults = sessions
    .filter((s) => s.movement_id === movementId)
    .slice(-2)
    .map(() => ({ totalScore: 0 }));

  const result = orchestrateAnalysis(
    {
      repId: captureId,
      movementId,
      cameraAngle,
      previousResults: priorResults as unknown as MovementScoringResult[],
    },
    { isDemoMode: false }
  );

  const payload = mapScoringResultToWritePayload(result, {
    repCaptureId: captureId,
    sessionId,
    athleteId: userId,
    // The database column is a nullable UUID FK. Registry keys such as
    // "fsa-v2" are domain identifiers, not database UUIDs.
    scoringModelId: null,
  });

  const written = await writeRepAnalysis(supabase, payload);

  await supabase
    .from("rep_captures")
    .update({
      analysis_status: payload.analysis.status,
      primary_score: result.totalScore,
      rep_band: payload.analysis.rep_band,
    })
    .eq("id", captureId);

  // The reporter is fail-closed to one operator-configured synthetic athlete.
  // Missing or mismatched configuration returns without making a request, and
  // delivery failures never change the accepted Vanta analysis transaction.
  try {
    const delivery = await reportVantaAssessmentToAthleteHouze({
      sourceRecordId: written.analysis.id,
      repCaptureId: captureId,
      sourceAthleteId: userId,
      occurredAt: result.analyzedAt,
      movementId: result.movementId,
      totalScore: result.totalScore,
      confidenceScore: result.confidenceScore,
      analysisStatus: payload.analysis.status ?? "unknown",
      manualReviewRequired: result.confidenceRating.requiresReview,
      environment: sourceEnvironment(),
    });
    if (opts.requireAthleteHouzeDelivery && !delivery.ok) {
      const reason =
        "skipped" in delivery
          ? delivery.reason
          : `${delivery.error}:${delivery.status ?? "network"}`;
      throw new Error(`Synthetic canary report delivery failed (${reason}).`);
    }
  } catch (error) {
    if (opts.requireAthleteHouzeDelivery) throw error;
    // Fail open for ordinary Vanta analysis; no athlete data is logged.
  }

  // ── Update active mission ─────────────────────────────────────────────────────
  const activeMissions = await listAthleteMissions(supabase, userId);
  const activeMovementMission = activeMissions.find(
    (m) =>
      m.movement_id === movementId &&
      (m.status === "assigned" || m.status === "in_progress")
  );

  if (activeMovementMission) {
    const domainMission: Mission = {
      id: activeMovementMission.id,
      movementId,
      type: activeMovementMission.goal_type === "review" ? "review" : "threshold",
      title: activeMovementMission.title,
      description: activeMovementMission.description ?? "",
      targetScore: activeMovementMission.target_score ?? 70,
      status:
        activeMovementMission.status === "in_progress" ? "in-progress" : "pending",
      assignedAt: activeMovementMission.created_at,
      expiresAt:
        activeMovementMission.due_at ??
        new Date(
          new Date(activeMovementMission.created_at).getTime() + 48 * 60 * 60 * 1000
        ).toISOString(),
    };

    const { completed, updatedMission } = evaluateTrialCompletion(domainMission, result);

    if (completed) {
      await updateMission(supabase, activeMovementMission.id, {
        status: "completed",
        completed_at: new Date().toISOString(),
        result_summary: {
          completionRepId: captureId,
          finalScore: result.totalScore,
        },
      });
    } else if (
      updatedMission.status === "in-progress" &&
      activeMovementMission.status !== "in_progress"
    ) {
      await updateMission(supabase, activeMovementMission.id, { status: "in_progress" });
    }

    if (completed) {
      const nextMission = assignMissionFromRep(result, new Date().toISOString());
      await createMission(supabase, {
        athlete_id: userId,
        coach_id: userId,
        movement_id: movementId,
        goal_type:
          nextMission.type === "review"
            ? "review"
            : nextMission.type === "threshold"
              ? "score_target"
              : "consistency",
        status: "assigned",
        title: nextMission.title,
        description: nextMission.description,
        target_score: nextMission.targetScore,
        due_at: nextMission.expiresAt,
        config: {
          basedOnRepId: captureId,
          primaryFaultId: result.primaryFault?.faultId ?? null,
          primaryCueId: result.primaryCue?.cueId ?? null,
        },
      });
    }
  }

  return {
    repCaptureId: captureId,
    repAnalysisId: written.analysis.id,
    totalScore: result.totalScore,
    confidenceLevel: result.confidenceRating.level,
    requiresReview: result.confidenceRating.requiresReview,
  };
}

/**
 * Executes one operator-controlled, model-only Athlete Houze canary through
 * Vanta's real authenticated persistence path.
 *
 * The action is unavailable unless reporting is configured in canary mode and
 * the signed-in user is the exact configured source UUID. It has no real-
 * athlete mode and becomes inert when the canary environment variables are
 * removed.
 */
export async function runAthleteHouzeSyntheticCanaryAction(): Promise<SubmitRepResult> {
  const config = loadAthleteHouzeReporterConfig();
  if (!config) {
    throw new Error("Synthetic canary is disabled.");
  }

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

/**
 * Single-call path (no video file): creates the rep capture row and runs
 * analysis in one server round-trip. Use `source: "model_only"` for the
 * Score-without-clip path. Legacy rows stored with `source: "record"` are
 * treated identically. Prefer the upload flow for real-world feedback.
 */
export async function submitRepAction(
  input: SubmitRepInput
): Promise<SubmitRepResult> {
  const { user, supabase } = await getAuthenticatedUser();

  const isModelOnly = input.source === "model_only" || input.source === "record";

  const capture = await createRepCapture(supabase, {
    session_id: input.sessionId,
    athlete_id: user.id,
    movement_id: input.movementId,
    camera_angle: input.cameraAngle as "front" | "side" | "rear" | "three_quarter",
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
): Promise<CreateRepCaptureResult> {
  const parsed = MovementIdSchema.safeParse(input.movementId);
  if (!parsed.success) {
    throw new Error(`Invalid movement: ${input.movementId}`);
  }

  const { user, supabase } = await getAuthenticatedUser();
  const insertPayload = {
    session_id: input.sessionId,
    athlete_id: user.id,
    movement_id: input.movementId,
    camera_angle: input.cameraAngle as "front" | "side" | "rear" | "three_quarter",
    analysis_status: "queued" as const,
    captured_at: new Date().toISOString(),
    duration_ms: input.durationMs ?? null,
    upload_metadata: {
      source: input.source,
      cameraAngle: input.cameraAngle,
      retryOfRepId: input.retryOfRepId ?? null,
      clipLabel: input.clipLabel ?? null,
      frameRate: input.frameRate ?? null,
    },
  };

  console.info("[createRepCaptureAction] configured Supabase URL", {
    projectUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null,
  });
  console.info("[createRepCaptureAction] auth user id", { authUserId: user.id });
  console.info("[createRepCaptureAction] athlete id", { athleteId: insertPayload.athlete_id });
  console.info("[createRepCaptureAction] session id", { sessionId: input.sessionId });
  console.info("[createRepCaptureAction] movement id", { movementId: input.movementId });
  console.info("[createRepCaptureAction] insert payload", insertPayload);

  const { data: capture, error } = await supabase
    .from("rep_captures")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error) {
    console.error("[createRepCaptureAction] insert error", {
      code: error.code ?? null,
      message: error.message ?? null,
      details: error.details ?? null,
      hint: error.hint ?? null,
      insertPayload,
    });
    throw new Error(`Unable to create rep capture: ${error.message}`);
  }

  if (!capture) {
    console.error("[createRepCaptureAction] insert returned no row", { insertPayload });
    throw new Error("Unable to create rep capture: no row returned");
  }

  console.info("[createRepCaptureAction] insert result", capture);

  return {
    repCaptureId: capture.id,
    athleteId: user.id,
    sessionId: input.sessionId,
  };
}

/**
 * Phase 2 of a two-phase upload: stamps the storage coordinates onto the
 * rep_captures row, then runs the analysis pipeline and returns the result.
 * If no storage paths are supplied the row is still analyzed (Phase 1 scoring
 * is seeded and does not require actual video bytes).
 */
export async function analyzeRepAction(
  input: AnalyzeRepInput
): Promise<SubmitRepResult> {
  const parsed = MovementIdSchema.safeParse(input.movementId);
  if (!parsed.success) {
    throw new Error(`Invalid movement: ${input.movementId}`);
  }

  const { user, supabase } = await getAuthenticatedUser();

  await updateRepCapture(supabase, input.repCaptureId, {
    analysis_status: "processing",
    ...(input.videoPath != null
      ? { video_path: input.videoPath, storage_bucket: input.storageBucket ?? null }
      : {}),
    ...(input.thumbnailPath != null
      ? {
          thumbnail_path: input.thumbnailPath,
          thumbnail_bucket: input.thumbnailBucket ?? null,
        }
      : {}),
    ...(input.durationMs != null ? { duration_ms: input.durationMs } : {}),
  });

  return runAnalysisForCaptureId(supabase, user.id, input.repCaptureId, {
    sessionId: input.sessionId,
    movementId: input.movementId,
    cameraAngle: input.cameraAngle,
    retryOfRepId: input.retryOfRepId,
  });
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
  };
}

export type TriggerAnalysisOutcome = "triggered" | "already_complete" | "failed";

export interface TriggerAnalysisResult {
  outcome: TriggerAnalysisOutcome;
  repCaptureId: string;
  repAnalysisId?: string;
  totalScore?: number;
  error?: string;
}

/**
 * Triggers (or re-triggers) analysis for a rep_captures row owned by the
 * authenticated athlete.
 *
 * - queued / failed / processing → stamps status "processing", runs the full
 *   scoring pipeline via runAnalysisForCaptureId, then returns "triggered".
 * - completed / published / needs_review → returns "already_complete" without
 *   re-running (the processing page should redirect to /app/result/[repId]).
 * - Rep not found or wrong owner → returns "failed" with a human-readable error.
 *
 * If analysis itself throws, the capture row is stamped "failed" and the
 * outcome is "failed" so the processing page can surface a retry path.
 */
export async function triggerRepAnalysisFromCaptureAction(
  repId: string
): Promise<TriggerAnalysisResult> {
  const { user, supabase } = await getAuthenticatedUser();

  const { data } = await supabase
    .from("rep_captures")
    .select("*")
    .eq("id", repId)
    .eq("athlete_id", user.id)
    .maybeSingle();

  if (!data) {
    return {
      outcome: "failed",
      repCaptureId: repId,
      error: "Rep not found or access denied.",
    };
  }

  const terminalStatuses: AnalysisStatus[] = ["completed", "published", "needs_review"];
  if (terminalStatuses.includes(data.analysis_status)) {
    return { outcome: "already_complete", repCaptureId: repId };
  }

  const parsed = MovementIdSchema.safeParse(data.movement_id);
  if (!parsed.success) {
    await supabase
      .from("rep_captures")
      .update({ analysis_status: "failed" })
      .eq("id", repId);
    return {
      outcome: "failed",
      repCaptureId: repId,
      error: `Unknown movement: ${data.movement_id}`,
    };
  }

  try {
    await supabase
      .from("rep_captures")
      .update({ analysis_status: "processing" })
      .eq("id", repId);

    const result = await runAnalysisForCaptureId(supabase, user.id, repId, {
      sessionId: data.session_id,
      movementId: parsed.data,
      cameraAngle: (data.camera_angle ?? "side") as AnalysisCameraAngle,
    });

    return {
      outcome: "triggered",
      repCaptureId: repId,
      repAnalysisId: result.repAnalysisId,
      totalScore: result.totalScore,
    };
  } catch (err) {
    await supabase
      .from("rep_captures")
      .update({ analysis_status: "failed" })
      .eq("id", repId);

    return {
      outcome: "failed",
      repCaptureId: repId,
      error: err instanceof Error ? err.message : "Analysis failed unexpectedly.",
    };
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
  primaryCueText: string | null;
  primaryCueCoachNote: string | null;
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
      .in("analysis_status", ["completed", "published"])
      .neq("id", repId)
      .limit(1);
    hasComparisonRep = (others ?? []).length > 0;
  }

  const publishedToAthlete = bundle.analysis.published_to_athlete;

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
    primaryCueText: result.primaryCue?.athleteCue ?? null,
    primaryCueCoachNote: result.primaryCue?.coachNote ?? null,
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
      .in("analysis_status", ["completed", "published"])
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
      .in("analysis_status", ["completed", "published"])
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
    .in("analysis_status", ["completed", "published", "needs_review"])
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
  movementScore: number;
  movementScoreLabel: string;
  topIssue: string | null;
  velocityAvgMps: number | null;
  loadLabel: string | null;
  coachingSummary: string | null;
  coachingTopPriority: string | null;
  coachingNextSessionFocus: string | null;
}

export async function listAthleteHistoryAction(
  limit = 120
): Promise<AthleteHistoryItem[]> {
  const { user, supabase } = await getAuthenticatedUser();
  const maxRows = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 400) : 120;

  const { data: captures } = await supabase
    .from("rep_captures")
    .select("id, session_id, movement_id, captured_at, analysis_status, upload_metadata")
    .eq("athlete_id", user.id)
    .order("captured_at", { ascending: false })
    .limit(maxRows);

  if (!captures || captures.length === 0) {
    return [];
  }

  const captureIds = captures.map((capture) => capture.id);
  const { data: analyses } = await supabase
    .from("rep_analyses")
    .select("rep_capture_id, primary_score, analyzed_at, raw_output")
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
    const movementScore =
      movementScoreObject && typeof movementScoreObject.total === "number"
        ? Number(movementScoreObject.total)
        : Number(analysis?.primary_score ?? 0);
    const movementScoreLabel =
      movementScoreObject && typeof movementScoreObject.label === "string"
        ? String(movementScoreObject.label)
        : "Solid";
    const topIssue =
      feedbackItems.length > 0 && typeof feedbackItems[0].issueTitle === "string"
        ? String(feedbackItems[0].issueTitle)
        : null;
    const coachingNote = normalizeCoachingNote({
      persisted: rawOutput.coachingNote,
      exerciseType,
      movementScore,
      movementScoreLabel,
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
      topIssue,
      velocityAvgMps,
      loadLabel,
      coachingSummary: coachingNote.summary,
      coachingTopPriority: coachingNote.topPriority,
      coachingNextSessionFocus: coachingNote.nextSessionFocus,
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

export type SearchSpotifyTracksActionResult =
  | { ok: true; tracks: SpotifyTrackSearchResult[] }
  | { ok: false; error: string; code?: string };

export async function searchSpotifyTracksAction(
  query: string
): Promise<SearchSpotifyTracksActionResult> {
  try {
    await getAuthenticatedUser();
    const out = await searchSpotifyTracks(query);
    if (!out.ok) {
      return { ok: false, error: out.message, code: out.code };
    }
    return { ok: true, tracks: out.tracks };
  } catch {
    return { ok: false, error: "Unable to search Spotify." };
  }
}

export type ImportSpotifyTrackActionInput = {
  result: SpotifyTrackSearchResult;
  bpm: number | null;
  playbackMode: SpotifyPlaybackMode;
};

export async function importSpotifyTrackAction(
  input: ImportSpotifyTrackActionInput
): Promise<
  { ok: true; track: MusicTrackDto } | { ok: false; error: string; code?: string }
> {
  try {
    const { user, supabase } = await getAuthenticatedUser();
    const bpm = parseOptionalMusicBankBpm(input.bpm);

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
    });

    if (normalized.provider !== "spotify") {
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
      error: error instanceof Error ? error.message : "Unable to import Spotify track.",
    };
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
    const created = await createChallengeAttempt(supabase, {
      athlete_id: normalized.athleteId,
      rep_analysis_id: normalized.repAnalysisId,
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
