/**
 * Production Hybrid Adapter
 *
 * The real analysis path for uploaded reps. Supports three input modes:
 *
 * 1. Pose frames (LandmarkFrame[]) — extracts metrics deterministically via
 *    rule-based geometry; per-metric confidence from landmark visibility.
 *
 * 2. Pre-computed metric observations — skips frame analysis; scores
 *    whatever the caller provides. Confidence defaults to the mean of
 *    per-metric confidence scores, or `confidenceOverride`.
 *
 * 3. Neither — not enough information to score; returns an explicit insufficient-data
 *    result (no fabricated metric rows).
 *
 * Confidence routing (handled inside `scoreRep` via `calculateConfidenceRating`):
 *   ≥ 80 → "high"   — result published to athlete automatically.
 *   55–79 → "medium" — result published, flagged for optional review.
 *   < 55 → "low"    — result created, NOT published, queued for coach review.
 *   < CONFIDENCE_ABORT_THRESHOLD (30) → insufficient-data path (no fabricated scores).
 *
 * Demo mode is NOT handled here. Callers must use `mockAnalysisEngine` for demo.
 */

import type { AnalysisAdapter, AnalysisRequest, LandmarkFrame } from "./types";
import type { MovementScoringResult } from "@/types/analysis";
import { MOVEMENT_IDS } from "@/types/movements";
import { scoreRep } from "@/modules/scoring";
import {
  extractMetricsFromFrames,
  CONFIDENCE_ABORT_THRESHOLD,
} from "./landmark-extractor";
import { buildInsufficientMovementResult } from "./insufficient-data-result";
import {
  assessJointMapCapture,
  planJointMapProcessing,
} from "@/modules/joint-map";

const ADAPTER_ID = "production-hybrid-v1";
const PROVIDER = "vanta-rule-engine";

/**
 * Extracts typed LandmarkFrame[] from `request.rawPayload` if present.
 * Callers that have already set `request.metricObservations` directly
 * do not need to populate rawPayload.
 */
function extractPoseFrames(request: AnalysisRequest): LandmarkFrame[] | null {
  // Prefer explicitly typed frames via the PoseEstimationRequest extension
  if (
    typeof request.rawPayload === "object" &&
    request.rawPayload !== null &&
    "poseFrames" in request.rawPayload &&
    Array.isArray((request.rawPayload as { poseFrames: unknown }).poseFrames)
  ) {
    const raw = (request.rawPayload as { poseFrames: unknown[] }).poseFrames;
    // Validate minimal shape: each element must have frameIndex and landmarks
    const typed = raw.filter(
      (f): f is LandmarkFrame =>
        typeof f === "object" &&
        f !== null &&
        "frameIndex" in f &&
        "landmarks" in f &&
        typeof (f as LandmarkFrame).landmarks === "object"
    );
    return typed.length > 0 ? typed : null;
  }

  return null;
}

/**
 * Computes an overall confidence score from a set of metric observations
 * when no adapter-level confidence has been explicitly provided.
 */
function deriveConfidenceFromMetrics(
  metricObservations: { confidenceScore?: number }[]
): number {
  const scores = metricObservations
    .map((m) => m.confidenceScore)
    .filter((s): s is number => s !== undefined);

  if (scores.length === 0) return 55;
  return Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length);
}

export const productionHybridAdapter = {
  adapterId: ADAPTER_ID,
  provider: PROVIDER,
  supportedMovements: [...MOVEMENT_IDS],

  analyze(request: AnalysisRequest): MovementScoringResult {
    // ── Path 1: Pose frames provided → extract metrics via rule engine ──────
    const poseFrames = extractPoseFrames(request);

    if (poseFrames !== null && poseFrames.length > 0) {
      const captureAssessment = assessJointMapCapture({
        movementId: request.movementId,
        cameraAngle: request.cameraAngle,
        frames: poseFrames,
      });

      if (captureAssessment.decision === "recapture") {
        return buildInsufficientMovementResult({
          repId: request.repId,
          movementId: request.movementId,
          cameraAngle: request.cameraAngle,
          reasons: [
            "Capture observability was not sufficient for automated scoring.",
            ...captureAssessment.reasons,
          ],
        });
      }

      const extraction = extractMetricsFromFrames(
        request.movementId,
        poseFrames,
        request.cameraAngle
      );

      if (extraction === null) {
        return buildInsufficientMovementResult({
          repId: request.repId,
          movementId: request.movementId,
          cameraAngle: request.cameraAngle,
          reasons: [
            "Too few pose frames for automated analysis (minimum not reached).",
          ],
        });
      }

      const processingPlan = planJointMapProcessing({
        captureAssessment,
        evidenceGraph: extraction.evidenceGraph,
        phaseEvents: extraction.phaseEvents,
      });
      const processingPlanNotes = [
        `Joint-map processing plan: route=${processingPlan.route}; current=${processingPlan.currentTier}; recommended=${processingPlan.recommendedTier}; relativeCost=${processingPlan.relativeCost}.`,
        ...processingPlan.reasons.map(
          (reason) => `Joint-map processing reason: ${reason}`
        ),
      ];

      const rawAdapterConfidence =
        request.confidenceOverride ?? extraction.overallConfidence;
      const adapterConfidence = Math.min(
        rawAdapterConfidence,
        captureAssessment.confidenceCap
      );
      const observabilityNotes = [
        `Joint-map observability: ${captureAssessment.observabilityScore}/100; decision=${captureAssessment.decision}; confidence cap=${captureAssessment.confidenceCap}.`,
        ...captureAssessment.reasons.map((reason) => `Joint-map evidence: ${reason}`),
      ];

      // Hard abort: if confidence is extremely low even before scoring,
      // route to manual review to avoid publishing meaningless scores.
      if (adapterConfidence < CONFIDENCE_ABORT_THRESHOLD) {
        return buildInsufficientMovementResult({
          repId: request.repId,
          movementId: request.movementId,
          cameraAngle: request.cameraAngle,
          reasons: [
            `Landmark visibility was too low (confidence ${Math.round(adapterConfidence)}; need ≥${CONFIDENCE_ABORT_THRESHOLD}) for a fair automated grade.`,
          ],
        });
      }

      return scoreRep({
        repId: request.repId,
        movementId: request.movementId,
        provider: PROVIDER,
        adapterId: ADAPTER_ID,
        metricInputs: extraction.metricObservations,
        detectedFaultIds: request.detectedFaultIds,
        confidenceScore: adapterConfidence,
        repHistory: request.previousResults ?? [],
        notes: [
          ...extraction.notes,
          ...observabilityNotes,
          ...processingPlanNotes,
        ],
      });
    }

    // ── Path 2: Pre-computed metric observations provided ───────────────────
    if (request.metricObservations && request.metricObservations.length > 0) {
      const adapterConfidence =
        request.confidenceOverride ??
        deriveConfidenceFromMetrics(request.metricObservations);

      if (adapterConfidence < CONFIDENCE_ABORT_THRESHOLD) {
        return buildInsufficientMovementResult({
          repId: request.repId,
          movementId: request.movementId,
          cameraAngle: request.cameraAngle,
          reasons: [
            `Metric confidence was too low (${Math.round(adapterConfidence)}; need ≥${CONFIDENCE_ABORT_THRESHOLD}) to publish an automated score.`,
          ],
        });
      }

      return scoreRep({
        repId: request.repId,
        movementId: request.movementId,
        provider: PROVIDER,
        adapterId: ADAPTER_ID,
        metricInputs: request.metricObservations,
        detectedFaultIds: request.detectedFaultIds,
        confidenceScore: adapterConfidence,
        repHistory: request.previousResults ?? [],
        notes: ["Metrics provided directly; no pose frame analysis performed."],
      });
    }

    // ── Path 3: No analyzable input — honest insufficient-data result (no fabricated metrics)
    return buildInsufficientMovementResult({
      repId: request.repId,
      movementId: request.movementId,
      cameraAngle: request.cameraAngle,
      reasons: [
        "No pose frames or trusted metric observations were available for this clip.",
      ],
    });
  },
} satisfies AnalysisAdapter;
