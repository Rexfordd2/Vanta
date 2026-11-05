import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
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
import { getServerScoreWriter } from "@/lib/supabase/server-writer";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { markRepCaptureGradingFailed } from "@/lib/rep-processing/grading-failure";
import { computeVideoGradeForRepCapture } from "@/lib/rep-analysis/video-grade-for-result";
import {
  confidenceBandFromScore,
  emitAnalysisMetric,
} from "@/lib/analysis/analysis-metrics";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";
import { deriveRepCaptureAnalysisStatus } from "@/lib/analysis/derive-capture-analysis-status";
import { applyAutomatedResultContract } from "@/modules/faults/primary-leak-contract";
import {
  findCoachReviewBlockingWrite,
  resolveAnalysisIdempotency,
} from "@/lib/rep-analysis/analysis-idempotency";
import {
  reportVantaAssessmentToAthleteHouze,
  sourceEnvironment,
} from "@/lib/athlete-houze-reporter";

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
    requireAthleteHouzeDelivery?: boolean;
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
    const idempotency = await resolveAnalysisIdempotency(supabase, captureId, {
      athleteId: userId,
    });
    if (idempotency.decision === "return_existing" && idempotency.analysisId) {
      const { data: existing } = await supabase
        .from("rep_analyses")
        .select("id, primary_score, confidence_summary, manual_review_required")
        .eq("id", idempotency.analysisId)
        .maybeSingle();

      if (existing) {
        const conf = (existing.confidence_summary ?? {}) as {
          level?: "high" | "medium" | "low";
          requiresReview?: boolean;
        };
        return {
          repCaptureId: captureId,
          repAnalysisId: existing.id,
          totalScore: Number(existing.primary_score) || 0,
          confidenceLevel: conf.level ?? "medium",
          requiresReview: Boolean(
            conf.requiresReview ?? existing.manual_review_required
          ),
        };
      }
    }

    const coachBlockedId = await findCoachReviewBlockingWrite(supabase, captureId);
    if (coachBlockedId) {
      return {
        repCaptureId: captureId,
        repAnalysisId: coachBlockedId,
        totalScore: 0,
        confidenceLevel: "medium",
        requiresReview: false,
      };
    }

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

    const displayScore =
      videoGrade != null &&
      videoGrade.sufficient &&
      videoGrade.overall_score != null
        ? videoGrade.overall_score
        : null;
    const contracted = applyAutomatedResultContract(result, { displayScore });

    const payload = mapScoringResultToWritePayload(contracted, {
      repCaptureId: captureId,
      sessionId,
      athleteId: userId,
      scoringModelId: null,
      supplementaryRawPayload,
      videoGrade,
    });
    payload.analysis.score_provenance =
      hasPoseFrames && !insufficient ? "server_pose" : "server_no_evidence";

    const writer = getServerScoreWriter(supabase);
    if (writer !== supabase) {
      const { data: owned } = await supabase
        .from("rep_captures")
        .select("id")
        .eq("id", captureId)
        .eq("athlete_id", userId)
        .maybeSingle();
      if (!owned) {
        throw new Error("Rep capture does not belong to this athlete.");
      }
    }

    // Re-check coach review immediately before upsert (concurrent race).
    const blockedBeforeWrite = await findCoachReviewBlockingWrite(
      supabase,
      captureId
    );
    if (blockedBeforeWrite) {
      return {
        repCaptureId: captureId,
        repAnalysisId: blockedBeforeWrite,
        totalScore: Number(payload.analysis.primary_score) || contracted.totalScore,
        confidenceLevel: contracted.confidenceRating.level,
        requiresReview: false,
      };
    }

    const written = await writeRepAnalysis(writer, payload);

    try {
      const delivery = await reportVantaAssessmentToAthleteHouze({
        sourceRecordId: written.analysis.id,
        repCaptureId: captureId,
        sourceAthleteId: userId,
        occurredAt: contracted.analyzedAt,
        movementId: contracted.movementId,
        totalScore: payload.analysis.primary_score ?? contracted.totalScore,
        confidenceScore: contracted.confidenceScore,
        analysisStatus: payload.analysis.status ?? "unknown",
        manualReviewRequired: contracted.confidenceRating.requiresReview,
        environment: sourceEnvironment(),
      });
      if (opts.requireAthleteHouzeDelivery && !delivery.ok) {
        const reason = "skipped" in delivery
          ? delivery.reason
          : `${delivery.error}:${delivery.status ?? "network"}`;
        throw new Error(`Synthetic canary report delivery failed (${reason}).`);
      }
    } catch (error) {
      if (opts.requireAthleteHouzeDelivery) throw error;
    }

    const band = confidenceBandFromScore(contracted.confidenceScore, {
      insufficient,
    });

    emitAnalysisMetric({
      name: "analysis_completed",
      props: {
        movementId,
        confidenceBand: band,
        frameCount,
        analysisDurationMs,
        publishedToAthlete: contracted.publishedToAthlete,
        adapterId: contracted.adapterId,
      },
    });

    if (contracted.confidenceRating.requiresReview || insufficient) {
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

    const effectiveScore = payload.analysis.primary_score ?? contracted.totalScore;
    const missionResult: MovementScoringResult = {
      ...contracted,
      totalScore: effectiveScore,
    };

    const captureStatus = deriveRepCaptureAnalysisStatus(contracted);
    const capturePatch = {
      analysis_status: captureStatus,
      primary_score: payload.analysis.primary_score,
      rep_band: payload.analysis.rep_band,
    };
    let { error: statusError } = await writer
      .from("rep_captures")
      .update(capturePatch)
      .eq("id", captureId)
      .eq("athlete_id", userId);
    if (statusError && /timeout/i.test(statusError.message ?? "")) {
      ({ error: statusError } = await writer
        .from("rep_captures")
        .update(capturePatch)
        .eq("id", captureId)
        .eq("athlete_id", userId));
    }
    if (statusError) {
      throw new Error(`Could not save the capture result: ${statusError.message}`);
    }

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
            primaryFaultId: contracted.primaryFault?.faultId ?? null,
            primaryCueId: contracted.primaryCue?.cueId ?? null,
          },
        });
      }
    }

    return {
      repCaptureId: captureId,
      repAnalysisId: written.analysis.id,
      totalScore: payload.analysis.primary_score ?? contracted.totalScore,
      confidenceLevel: contracted.confidenceRating.level,
      requiresReview: contracted.confidenceRating.requiresReview,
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
      const { data: written } = await supabase
        .from("rep_analyses")
        .select("status")
        .eq("rep_capture_id", captureId)
        .maybeSingle();
      const writtenStatus = written?.status;
      if (writtenStatus === "needs_review" || writtenStatus === "graded" || writtenStatus === "completed") {
        const nextStatus = writtenStatus === "needs_review" ? "needs_review" : "graded";
        await supabase
          .from("rep_captures")
          .update({ analysis_status: nextStatus })
          .eq("id", captureId);
      } else {
        await markRepCaptureGradingFailed(supabase, captureId, msg);
      }
    }
    throw err;
  }
}
