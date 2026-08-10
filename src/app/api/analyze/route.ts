/**
 * POST /api/analyze
 *
 * Production analysis endpoint. Accepts a rep submission, runs the hybrid
 * analysis engine, persists the result to Supabase, and returns the scored
 * `MovementScoringResult`.
 *
 * This route is NOT used in demo mode. The demo flow calls `mockAnalysisEngine`
 * directly from `demo-athlete-session.ts` without touching this endpoint.
 *
 * ── Input ────────────────────────────────────────────────────────────────────
 * {
 *   repCaptureId   string          – rep_captures.id
 *   sessionId      string          – sessions.id
 *   athleteId      string          – athlete_profiles.id
 *   movementId     MovementId      – one of the four Phase 1 movements
 *   scoringModelId string|null     – scoring_models.id (e.g. "fsa-v2")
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
 * - neither                → manualReviewFallback (queued for coach)
 * - confidence < 30        → manualReviewFallback regardless of input
 *
 * ── Response ─────────────────────────────────────────────────────────────────
 * 200: { result: MovementScoringResult; repAnalysisId: string }
 * 400: { error: string }  – validation failure
 * 401: { error: string }  – missing / invalid auth
 * 500: { error: string }  – unexpected failure
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { MOVEMENT_IDS } from "@/types/movements";
import { MovementScoringResultSchema } from "@/types/analysis";
import type { MovementScoringResult } from "@/types/analysis";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { getScoringModel } from "@/modules/scoring-models";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { writeRepAnalysis } from "@/lib/supabase/repositories/sessions";
import {
  mapScoringResultToWritePayload,
} from "@/lib/supabase/repositories/analysis-mapper";
import {
  reportVantaAssessmentToAthleteHouze,
  sourceEnvironment,
} from "@/lib/athlete-houze-reporter";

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
  scoringModelId: z.string().nullable().optional(),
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
  // ── Auth check ─────────────────────────────────────────────────────────────
  const authHeader = req.headers.get("Authorization");
  const accessToken = authHeader?.replace(/^Bearer\s+/i, "").trim();

  if (!accessToken) {
    return NextResponse.json(
      { error: "Missing Authorization header." },
      { status: 401 }
    );
  }

  // ── Parse & validate body ───────────────────────────────────────────────────
  let body: AnalyzeRequest;
  try {
    const raw = await req.json();
    const parsed = AnalyzeRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map((i) => i.message).join("; ") },
        { status: 400 }
      );
    }
    body = parsed.data;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  // ── Resolve scoring model id ────────────────────────────────────────────────
  // Fall back to the canonical model id from the in-memory registry when the
  // caller does not supply one (avoids a DB lookup on the hot path).
  const resolvedScoringModelId =
    body.scoringModelId ?? getScoringModel(body.movementId).id;

  // ── Run analysis (pure domain, no DB) ──────────────────────────────────────
  const result = orchestrateAnalysis(
    {
      repId: body.repCaptureId,
      movementId: body.movementId,
      cameraAngle: body.cameraAngle,
      metricObservations: body.metricObservations,
      detectedFaultIds: undefined,
      previousResults: body.previousResults as MovementScoringResult[] | undefined,
      confidenceOverride: body.confidenceOverride,
      rawPayload: body.poseFrames ? { poseFrames: body.poseFrames } : undefined,
    },
    { isDemoMode: false }
  );

  // ── Persist ─────────────────────────────────────────────────────────────────
  const supabase = createSupabaseServerClient(accessToken);

  const payload = mapScoringResultToWritePayload(result, {
    repCaptureId: body.repCaptureId,
    sessionId: body.sessionId,
    athleteId: body.athleteId,
    scoringModelId: resolvedScoringModelId,
  });

  let repAnalysisId: string;
  try {
    const written = await writeRepAnalysis(supabase, payload);
    repAnalysisId = written.analysis.id;

    // Mirror the top-level status back onto rep_captures so the UI can poll a
    // single row without joining to rep_analyses every time.
    await supabase
      .from("rep_captures")
      .update({
        analysis_status: payload.analysis.status,
        primary_score: result.totalScore,
        rep_band: payload.analysis.rep_band,
      })
      .eq("id", body.repCaptureId);
  } catch (err) {
    console.error("[/api/analyze] persistence failure", err);
    return NextResponse.json(
      { error: "Analysis completed but could not be saved. Please retry." },
      { status: 500 }
    );
  }

  // ── Validate result shape before returning ─────────────────────────────────
  const validated = MovementScoringResultSchema.safeParse(result);
  if (!validated.success) {
    console.error(
      "[/api/analyze] result failed schema validation",
      validated.error
    );
    return NextResponse.json(
      { error: "Internal scoring error. Result shape is invalid." },
      { status: 500 }
    );
  }

  // This reporter is hard-gated to one operator-configured synthetic source
  // athlete. Missing or mismatched configuration returns before any request.
  // Delivery failure never changes the accepted Vanta analysis transaction.
  try {
    await reportVantaAssessmentToAthleteHouze({
      sourceRecordId: repAnalysisId,
      repCaptureId: body.repCaptureId,
      sourceAthleteId: body.athleteId,
      occurredAt: validated.data.analyzedAt,
      movementId: validated.data.movementId,
      totalScore: validated.data.totalScore,
      confidenceScore: validated.data.confidenceScore,
      analysisStatus: payload.analysis.status ?? "unknown",
      manualReviewRequired: validated.data.confidenceRating.requiresReview,
      environment: sourceEnvironment(),
    });
  } catch {
    // Fail open for the source transaction; the reporter emits no athlete logs.
  }

  return NextResponse.json({ result: validated.data, repAnalysisId });
}
