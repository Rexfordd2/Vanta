/**
 * POST /api/analyze
 *
 * Production analysis endpoint. Accepts a rep submission, runs the hybrid
 * analysis engine, persists the result to Supabase, and returns the scored
 * `MovementScoringResult`.
 *
 * Primary athlete upload flow uses `analyzeRepAction` (server action) with browser
 * pose sampling. This route remains the integration point for mobile apps, partner
 * CV pipelines, or tools that already have a Bearer user session.
 *
 * ── Input ────────────────────────────────────────────────────────────────────
 * {
 *   repCaptureId   string          – rep_captures.id
 *   sessionId      string          – sessions.id
 *   athleteId      string          – athlete_profiles.id
 *   movementId     MovementId      – one of the four Phase 1 movements
 *   scoringModelId string|null     – optional scoring_models UUID FK
 *   cameraAngle?   AnalysisCameraAngle
 *   poseFrames?    LandmarkFrame[] – client-extracted pose landmarks
 *   metricObservations? MetricObservation[]
 *   previousResults? { totalScore: number }[]
 *   confidenceOverride? number
 * }
 *
 * ── Routing ──────────────────────────────────────────────────────────────────
 * - poseFrames present     → landmark rule-engine extraction
 * - metricObservations     → direct scoring (precomputed pipeline)
 * - neither                → insufficient-data result (no fabricated metrics)
 * - confidence < 30        → insufficient-data for pre-computed metrics; landmark path similar
 *
 * ── Response ─────────────────────────────────────────────────────────────────
 * Envelope: { success: true; data: { result, repAnalysisId } } |
 *           { success: false; error: { code, message, details? } }
 */

import { NextRequest } from "next/server";
import { z } from "zod";
import { MOVEMENT_IDS } from "@/types/movements";
import { MovementScoringResultSchema } from "@/types/analysis";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServerScoreWriter } from "@/lib/supabase/server-writer";
import { writeRepAnalysis } from "@/lib/supabase/repositories/sessions";
import { buildPoseSupplementaryRawPayload } from "@/lib/analysis/pose-analysis-supplement";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import {
  mapScoringResultToWritePayload,
} from "@/lib/supabase/repositories/analysis-mapper";
import { deriveRepCaptureAnalysisStatus } from "@/lib/analysis/derive-capture-analysis-status";
import { computeVideoGradeForRepCapture } from "@/lib/rep-analysis/video-grade-for-result";
import { applyAutomatedResultContract } from "@/modules/faults/primary-leak-contract";
import {
  findCoachReviewBlockingWrite,
  resolveAnalysisIdempotency,
} from "@/lib/rep-analysis/analysis-idempotency";
import { getRepAnalysisBundle } from "@/lib/supabase/repositories/sessions";
import { reconstructScoringResultFromBundle } from "@/lib/supabase/repositories/coach-analysis-reconstructor";
import { FRIENDLY_MESSAGES } from "@/lib/server/api-result-types";
import { logServerFailure } from "@/lib/server/server-observability";
import { jsonApiOk, jsonApiError } from "@/lib/api/next-json-envelope";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMITS,
} from "@/lib/server/rate-limit";
import {
  isTrustedMutatingOrigin,
  untrustedOriginResponse,
} from "@/lib/server/request-origin";
import {
  reportPersistedVantaAssessment,
  sourceEnvironment,
} from "@/lib/athlete-houze-reporter";
import { rememberConsentedVantaDelivery } from "@/lib/athlete-houze-outbox-store";
import {
  readHouzeEnrollmentStatus,
  type EnrollmentWriter,
} from "@/lib/athlete-houze-enrollment";

// ─── Request Validation ───────────────────────────────────────────────────────

const LandmarkPointSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number().optional(),
  visibility: z.number().optional(),
});

const LandmarkFrameSchema = z.object({
  frameIndex: z.number().int().nonnegative(),
  timestampMs: z.number().nonnegative(),
  landmarks: z.record(LandmarkPointSchema),
});

const MetricObservationSchema = z.object({
  metricId: z.string().min(1),
  score: z.number().min(0).max(100),
  confidenceScore: z.number().min(0).max(100).optional(),
  rawValue: z.number().nullable().optional(),
});

const AnalyzeRequestSchema = z.object({
  repCaptureId: z.string().uuid("repCaptureId must be a UUID"),
  sessionId: z.string().uuid("sessionId must be a UUID"),
  athleteId: z.string().uuid("athleteId must be a UUID"),
  movementId: z.enum(MOVEMENT_IDS),
  scoringModelId: z
    .string()
    .uuid("scoringModelId must be a UUID")
    .nullable()
    .optional(),
  cameraAngle: z
    .enum(["front", "front_45", "side", "rear", "rear_45", "three_quarter"])
    .optional(),
  poseFrames: z.array(LandmarkFrameSchema).optional(),
  metricObservations: z.array(MetricObservationSchema).optional(),
  previousResults: z
    .array(z.object({ totalScore: z.number().min(0).max(100) }))
    .optional(),
  confidenceOverride: z.number().min(0).max(100).optional(),
});

type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const route = "POST /api/analyze";

  if (!isTrustedMutatingOrigin(req)) {
    return untrustedOriginResponse();
  }

  const ip = getClientIp(req);
  const limit = checkRateLimit(ip, RATE_LIMITS.analyze);
  if (!limit.allowed) {
    return jsonApiError(
      "RATE_LIMITED",
      "Too many analysis requests. Try again later.",
      429,
      undefined,
      { headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  const authHeader = req.headers.get("Authorization");
  const accessToken = authHeader?.replace(/^Bearer\s+/i, "").trim();

  if (!accessToken) {
    logServerFailure({
      route,
      step: "auth_header",
      userId: null,
      videoId: null,
      errorCode: "UNAUTHORIZED",
      message: "Missing bearer token",
    });
    return jsonApiError("UNAUTHORIZED", FRIENDLY_MESSAGES.UNAUTHORIZED, 401);
  }

  let body: AnalyzeRequest;
  try {
    const raw = await req.json();
    const parsed = AnalyzeRequestSchema.safeParse(raw);
    if (!parsed.success) {
      logServerFailure({
        route,
        step: "validate_body",
        userId: null,
        videoId: null,
        errorCode: "VALIDATION_ERROR",
        message: "Analyze request schema validation failed",
        internalCause: parsed.error,
      });
      return jsonApiError(
        "VALIDATION_ERROR",
        FRIENDLY_MESSAGES.VALIDATION_ERROR,
        400,
        {
          issues: parsed.error.issues.map((i) => ({ path: i.path, code: i.code })),
        }
      );
    }
    body = parsed.data;
  } catch {
    logServerFailure({
      route,
      step: "parse_json",
      userId: null,
      videoId: null,
      errorCode: "VALIDATION_ERROR",
      message: "Invalid JSON body",
    });
    return jsonApiError("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR, 400, {
      reason: "invalid_json",
    });
  }

  const supabase = createSupabaseServerClient(accessToken);
  const {
    data: { user: authUser },
    error: authUserError,
  } = await supabase.auth.getUser();

  if (authUserError || !authUser) {
    logServerFailure({
      route,
      step: "jwt",
      userId: null,
      videoId: body.repCaptureId,
      errorCode: "UNAUTHORIZED",
      message: "Invalid or expired bearer session",
      internalCause: authUserError ?? undefined,
    });
    return jsonApiError("UNAUTHORIZED", FRIENDLY_MESSAGES.UNAUTHORIZED, 401);
  }

  const userId = authUser.id;
  const { data: ownedCapture, error: ownedCaptureError } = await supabase
    .from("rep_captures")
    .select("id, athlete_id, session_id, movement_id")
    .eq("id", body.repCaptureId)
    .eq("athlete_id", userId)
    .maybeSingle();

  if (ownedCaptureError) {
    logServerFailure({
      route,
      step: "load_owned_rep_capture",
      userId,
      videoId: body.repCaptureId,
      errorCode: "VIDEO_DB_RECORD_FAILED",
      message: ownedCaptureError.message ?? "owned rep lookup failed",
      internalCause: ownedCaptureError,
    });
    return jsonApiError(
      "VIDEO_DB_RECORD_FAILED",
      FRIENDLY_MESSAGES.VIDEO_DB_RECORD_FAILED,
      500
    );
  }

  if (!ownedCapture) {
    logServerFailure({
      route,
      step: "authorize_rep_capture",
      userId,
      videoId: body.repCaptureId,
      errorCode: "UNAUTHORIZED",
      message: "rep capture not found for authenticated athlete",
    });
    return jsonApiError("UNAUTHORIZED", FRIENDLY_MESSAGES.UNAUTHORIZED, 403);
  }

  if (
    body.athleteId !== userId ||
    body.sessionId !== ownedCapture.session_id ||
    body.movementId !== ownedCapture.movement_id
  ) {
    logServerFailure({
      route,
      step: "validate_payload_ownership_binding",
      userId,
      videoId: body.repCaptureId,
      errorCode: "VALIDATION_ERROR",
      message: "payload identifiers do not match owned rep capture",
    });
    return jsonApiError("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR, 400);
  }

  const idempotency = await resolveAnalysisIdempotency(supabase, body.repCaptureId, {
    athleteId: userId,
  });
  if (
    idempotency.decision === "return_existing" &&
    (idempotency.reason === "terminal_result" ||
      idempotency.reason === "coach_reviewed")
  ) {
    if (idempotency.analysisId) {
      const bundle = await getRepAnalysisBundle(supabase, body.repCaptureId);
      if (bundle) {
        const existingResult = reconstructScoringResultFromBundle(
          bundle.analysis,
          bundle.metrics,
          bundle.faults,
          bundle.cues
        );
        return jsonApiOk({
          result: existingResult,
          repAnalysisId: bundle.analysis.id,
          idempotent: true,
          reason: idempotency.reason,
        });
      }
    }
  }

  if (await findCoachReviewBlockingWrite(supabase, body.repCaptureId)) {
    const bundle = await getRepAnalysisBundle(supabase, body.repCaptureId);
    if (bundle) {
      const existingResult = reconstructScoringResultFromBundle(
        bundle.analysis,
        bundle.metrics,
        bundle.faults,
        bundle.cues
      );
      return jsonApiOk({
        result: existingResult,
        repAnalysisId: bundle.analysis.id,
        idempotent: true,
        reason: "coach_reviewed",
      });
    }
  }

  const resolvedScoringModelId = body.scoringModelId ?? null;

  const hasPoseFrames =
    body.poseFrames != null && body.poseFrames.length >= MIN_FRAMES_REQUIRED;

  let result: ReturnType<typeof orchestrateAnalysis>;
  try {
    result = orchestrateAnalysis(
      {
        repId: body.repCaptureId,
        movementId: body.movementId,
        cameraAngle: body.cameraAngle,
        metricObservations: hasPoseFrames ? undefined : body.metricObservations,
        detectedFaultIds: undefined,
        rawPayload: hasPoseFrames ? { poseFrames: body.poseFrames! } : undefined,
      },
      { isDemoMode: false }
    );
  } catch (err) {
    logServerFailure({
      route,
      step: "orchestrate_analysis",
      userId,
      videoId: body.repCaptureId,
      errorCode: "VIDEO_PROCESSING_FAILED",
      message: "orchestrateAnalysis threw",
      internalCause: err,
    });
    return jsonApiError(
      "VIDEO_PROCESSING_FAILED",
      FRIENDLY_MESSAGES.VIDEO_PROCESSING_FAILED,
      500
    );
  }

  const supplementaryRawPayload = buildPoseSupplementaryRawPayload(body.poseFrames, {
    adapterId: result.adapterId,
    frameCount: body.poseFrames?.length ?? 0,
    usableFrameCount: body.poseFrames?.length ?? 0,
    confidence: result.confidenceScore,
    requiresReview: result.confidenceRating.requiresReview,
    failureReason: result.confidenceRating.requiresReview
      ? result.confidenceRating.reasons[0] ?? null
      : null,
    reviewReason: result.confidenceRating.requiresReview
      ? result.confidenceRating.reasons[0] ?? null
      : null,
  });

  let videoGrade: Awaited<ReturnType<typeof computeVideoGradeForRepCapture>>;
  try {
    videoGrade = await computeVideoGradeForRepCapture(
      supabase,
      body.repCaptureId,
      ownedCapture.session_id,
      result,
      body.poseFrames
    );
  } catch (err) {
    logServerFailure({
      route,
      step: "compute_video_grade",
      userId,
      videoId: body.repCaptureId,
      errorCode: "VIDEO_GRADING_FAILED",
      message: "computeVideoGradeForRepCapture threw",
      internalCause: err,
    });
    return jsonApiError(
      "VIDEO_GRADING_FAILED",
      FRIENDLY_MESSAGES.VIDEO_GRADING_FAILED,
      500
    );
  }

  const displayScore =
    videoGrade != null &&
    videoGrade.sufficient &&
    videoGrade.overall_score != null
      ? videoGrade.overall_score
      : null;
  const contracted = applyAutomatedResultContract(result, { displayScore });

  const payload = mapScoringResultToWritePayload(contracted, {
    repCaptureId: body.repCaptureId,
    sessionId: ownedCapture.session_id,
    athleteId: userId,
    scoringModelId: resolvedScoringModelId,
    supplementaryRawPayload,
    videoGrade,
  });
  payload.analysis.score_provenance = hasPoseFrames
    ? "server_pose"
    : body.metricObservations
      ? "client_metrics"
      : "server_no_evidence";

  if (await findCoachReviewBlockingWrite(supabase, body.repCaptureId)) {
    const bundle = await getRepAnalysisBundle(supabase, body.repCaptureId);
    if (bundle) {
      const existingResult = reconstructScoringResultFromBundle(
        bundle.analysis,
        bundle.metrics,
        bundle.faults,
        bundle.cues
      );
      return jsonApiOk({
        result: existingResult,
        repAnalysisId: bundle.analysis.id,
        idempotent: true,
        reason: "coach_reviewed",
      });
    }
  }

  let repAnalysisId: string;
  try {
    const writer = getServerScoreWriter(supabase);
    const written = await writeRepAnalysis(writer, payload);
    repAnalysisId = written.analysis.id;

    const captureStatus = deriveRepCaptureAnalysisStatus(contracted);
    await writer
      .from("rep_captures")
      .update({
        analysis_status: captureStatus,
        primary_score: payload.analysis.primary_score,
        rep_band: payload.analysis.rep_band,
      })
      .eq("id", body.repCaptureId)
      .eq("athlete_id", userId);
  } catch (err) {
    logServerFailure({
      route,
      step: "persist_analysis",
      userId,
      videoId: body.repCaptureId,
      errorCode: "VIDEO_DB_RECORD_FAILED",
      message: "writeRepAnalysis or rep_captures mirror failed",
      internalCause: err,
    });
    return jsonApiError(
      "VIDEO_DB_RECORD_FAILED",
      FRIENDLY_MESSAGES.VIDEO_DB_RECORD_FAILED,
      500
    );
  }

  const validated = MovementScoringResultSchema.safeParse(contracted);
  if (!validated.success) {
    logServerFailure({
      route,
      step: "validate_result_schema",
      userId,
      videoId: body.repCaptureId,
      errorCode: "VIDEO_GRADING_FAILED",
      message: "MovementScoringResult schema validation failed after persist",
      internalCause: validated.error,
    });
    return jsonApiError(
      "VIDEO_GRADING_FAILED",
      FRIENDLY_MESSAGES.VIDEO_GRADING_FAILED,
      500
    );
  }

  try {
    const enrollment = await readHouzeEnrollmentStatus(
      supabase as unknown as EnrollmentWriter,
      userId,
    );
    const assessment = {
      sourceRecordId: repAnalysisId,
      repCaptureId: body.repCaptureId,
      sourceAthleteId: userId,
      occurredAt: validated.data.analyzedAt,
      movementId: validated.data.movementId,
      totalScore: validated.data.totalScore,
      confidenceScore: validated.data.confidenceScore,
      analysisStatus: payload.analysis.status ?? "unknown",
      manualReviewRequired: validated.data.confidenceRating.requiresReview,
      environment: sourceEnvironment(),
    };
    const delivery = await reportPersistedVantaAssessment(assessment, { enrollment });
    try {
      await rememberConsentedVantaDelivery({ enrollment, assessment, delivery });
    } catch {
      // A queue miss leaves the persisted analysis in place.
    }
  } catch {
    // Fail open for the accepted Vanta transaction.
  }

  return jsonApiOk({ result: validated.data, repAnalysisId });
}
