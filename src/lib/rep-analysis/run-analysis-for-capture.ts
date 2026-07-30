import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { getScoringModel } from "@/modules/scoring-models";
import { assignMissionFromRep, evaluateTrialCompletion } from "@/modules/missions";
import {
  writeRepAnalysis,
} from "@/lib/supabase/repositories/sessions";
import { mapScoringResultToWritePayload } from "@/lib/supabase/repositories/analysis-mapper";
import { buildPoseSupplementaryRawPayload } from "@/lib/analysis/pose-analysis-supplement";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { MovementId } from "@/types/movements";
import type { AnalysisCameraAngle, MovementScoringResult } from "@/types/analysis";
import type { Mission } from "@/types/missions";
import {
  listAthleteMissions,
  createMission,
  updateMission,
} from "@/lib/supabase/repositories/missions";
import type { SupabaseTypedClient } from "@/lib/supabase/types";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { markRepCaptureGradingFailed } from "@/lib/rep-processing/grading-failure";
import { computeVideoGradeForRepCapture } from "@/lib/rep-analysis/video-grade-for-result";
import {
  confidenceBandFromScore,
  emitAnalysisMetric,
} from "@/lib/analysis/analysis-metrics";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";
import { deriveRepCaptureAnalysisStatus } from "@/lib/analysis/derive-capture-analysis-status";

export interface RunAnalysisForCaptureResult {
  repCaptureId: string;
  repAnalysisId: string;
  totalScore: number;
  confidenceLevel: "high" | "medium" | "low";
  requiresReview: boolean;
}

/**
 * Runs the scoring pipeline for an existing rep_captures row and persists the
 * result. Shared by submitRepAction, analyzeRepAction, and the async video pipeline.
 */
export async function runAnalysisForCaptureId(
  supabase: SupabaseTypedClient,
  userId: string,
  captureId: string,
  opts: {
    sessionId: string;
    movementId: MovementId;
    cameraAngle: AnalysisCameraAngle;
    retryOfRepId?: string | null;
    poseFrames?: LandmarkFrame[];
  }
): Promise<RunAnalysisForCaptureResult> {
  const { sessionId, movementId, cameraAngle, poseFrames } = opts;
  const startedAt = Date.now();
  const frameCount = poseFrames?.length ?? 0;

  emitAnalysisMetric({
    name: "analysis_started",
    props: {
      movementId,
      source: "pipeline",
      hasPoseFrames: frameCount >= MIN_FRAMES_REQUIRED,
    },
  });

  try {
    const { data: recentCaptures } = await supabase
      .from("rep_captures")
      .select("id")
      .eq("athlete_id", userId)
      .eq("movement_id", movementId)
      .neq("id", captureId)
      .in("analysis_status", ["completed", "published", "needs_review", "graded"])
      .order("captured_at", { ascending: false })
      .limit(12);

    const recentCaptureRows = Array.isArray(recentCaptures)
      ? recentCaptures
      : recentCaptures
        ? [recentCaptures]
        : [];
    const recentCaptureIds = recentCaptureRows.map((row) => row.id);
    let priorResults: Array<{ totalScore: number }> = [];
    if (recentCaptureIds.length > 0) {
      const { data: priorAnalyses } = await supabase
        .from("rep_analyses")
        .select("primary_score, analyzed_at")
        .in("rep_capture_id", recentCaptureIds)
        .order("analyzed_at", { ascending: false });

      priorResults = (priorAnalyses ?? [])
        .map((row) => Number(row.primary_score))
        .filter((score) => Number.isFinite(score))
        .slice(0, 2)
        .map((score) => ({ totalScore: Math.round(score) }));
    }

    const scoringModel = getScoringModel(movementId);
    const hasPoseFrames = poseFrames != null && poseFrames.length >= MIN_FRAMES_REQUIRED;
    const result = orchestrateAnalysis(
      {
        repId: captureId,
        movementId,
        cameraAngle,
        previousResults: priorResults as unknown as MovementScoringResult[],
        rawPayload: hasPoseFrames ? { poseFrames: poseFrames! } : undefined,
      },
      { isDemoMode: false }
    );

    const analysisDurationMs = Date.now() - startedAt;
    const insufficient = isInsufficientDataAdapter(result);
    const supplementaryRawPayload = buildPoseSupplementaryRawPayload(poseFrames, {
      adapterId: result.adapterId,
      frameCount,
      usableFrameCount: frameCount,
      confidence: result.confidenceScore,
      requiresReview: result.confidenceRating.requiresReview || insufficient,
      failureReason: insufficient
        ? result.confidenceRating.reasons[0] ?? "insufficient_movement_data"
        : null,
      reviewReason: result.confidenceRating.requiresReview
        ? result.confidenceRating.reasons[0] ?? "requires_review"
        : null,
      analysisDurationMs,
    });

    const videoGrade = await computeVideoGradeForRepCapture(
      supabase,
      captureId,
      sessionId,
      result,
      poseFrames
    );

    const scoringModelId =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        scoringModel.id
      )
        ? scoringModel.id
        : null;

    const payload = mapScoringResultToWritePayload(result, {
      repCaptureId: captureId,
      sessionId,
      athleteId: userId,
      scoringModelId,
      supplementaryRawPayload,
      videoGrade,
    });

    const written = await writeRepAnalysis(supabase, payload);

    const band = confidenceBandFromScore(result.confidenceScore, {
      insufficient,
    });

    emitAnalysisMetric({
      name: "analysis_completed",
      props: {
        movementId,
        confidenceBand: band,
        frameCount,
        analysisDurationMs,
        publishedToAthlete: result.publishedToAthlete,
        adapterId: result.adapterId,
      },
    });

    if (result.confidenceRating.requiresReview || insufficient) {
      emitAnalysisMetric({
        name: "routed_to_manual_review",
        props: {
          movementId,
          reason: insufficient
            ? "insufficient_movement_data"
            : "low_confidence",
          confidenceBand: band,
          frameCount,
        },
      });
    }

    const effectiveScore = payload.analysis.primary_score ?? result.totalScore;
    const missionResult: MovementScoringResult = {
      ...result,
      totalScore: effectiveScore,
    };

    const captureStatus = deriveRepCaptureAnalysisStatus(result);
    await supabase
      .from("rep_captures")
      .update({
        analysis_status: captureStatus,
        primary_score: payload.analysis.primary_score,
        rep_band: payload.analysis.rep_band,
      })
      .eq("id", captureId);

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

      const { completed, updatedMission } = evaluateTrialCompletion(
        domainMission,
        missionResult
      );

      if (completed) {
        await updateMission(supabase, activeMovementMission.id, {
          status: "completed",
          completed_at: new Date().toISOString(),
          result_summary: {
            completionRepId: captureId,
            finalScore: effectiveScore,
          },
        });
      } else if (
        updatedMission.status === "in-progress" &&
        activeMovementMission.status !== "in_progress"
      ) {
        await updateMission(supabase, activeMovementMission.id, { status: "in_progress" });
      }

      if (completed) {
        const nextMission = assignMissionFromRep(missionResult, new Date().toISOString());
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
      totalScore: payload.analysis.primary_score ?? result.totalScore,
      confidenceLevel: result.confidenceRating.level,
      requiresReview: result.confidenceRating.requiresReview,
    };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : "Grading failed unexpectedly.").slice(
      0,
      2000
    );
    const { data: cap } = await supabase
      .from("rep_captures")
      .select("analysis_status")
      .eq("id", captureId)
      .maybeSingle();

    if (cap?.analysis_status === "grading") {
      await markRepCaptureGradingFailed(supabase, captureId, msg);
    }
    throw err;
  }
}
