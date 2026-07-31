/**
 * Shared analysis reconstruction helper.
 *
 * Converts raw DB rows from rep_analyses, metric_scores, detected_faults,
 * and recommended_cues back into a domain MovementScoringResult.
 *
 * Used by both athlete-state-reader and coach-state-reader.
 */

import type { MovementScoringResult, ConfidenceLevel } from "@/types/analysis";
import type { DetectedFault } from "@/types/faults";
import type { RecommendedCue } from "@/types/cues";
import type { MovementId } from "@/types/movements";
import type { ScoreBand } from "@/types/scoring";
import { getFaultById } from "@/modules/faults";
import { CUE_LIBRARY } from "@/modules/cues/library";

type JsonObj = Record<string, unknown>;

export function fromRepBand(band: string | null | undefined): ScoreBand {
  if (!band) return "developing";
  if (band === "needs_work") return "needs-work";
  return band as ScoreBand;
}

interface AnalysisLike {
  id: string;
  rep_capture_id: string;
  movement_id: string;
  processor: string | null;
  processor_version: string | null;
  primary_score: number | null;
  rep_band: string | null;
  next_action: string | null;
  manual_review_required: boolean;
  published_to_athlete: boolean;
  confidence_summary: unknown;
  score_breakdown: unknown;
  raw_output: unknown;
  analyzed_at: string | null;
  created_at: string;
}

interface MetricLike {
  rep_analysis_id: string;
  metric_key: string;
  metric_label: string;
  score: number;
  weight: number;
  score_band: string | null;
  details: unknown;
}

interface FaultLike {
  rep_analysis_id: string;
  fault_id: string;
  severity: "critical" | "major" | "minor";
  confidence: unknown;
  observation: string | null;
  is_primary: boolean;
}

interface CueLike {
  rep_analysis_id: string;
  cue_id: string;
  rank: number;
  rationale: string | null;
  is_primary: boolean;
}

function getCueDefinition(movementId: MovementId, cueId: string) {
  return (CUE_LIBRARY[movementId] ?? []).find((c) => c.id === cueId);
}

export function reconstructScoringResultFromBundle(
  analysis: AnalysisLike,
  metrics: MetricLike[],
  faults: FaultLike[],
  cues: CueLike[]
): MovementScoringResult {
  const movementId = analysis.movement_id as MovementId;
  const scoreBd = (analysis.score_breakdown ?? {}) as JsonObj;
  const confSum = (analysis.confidence_summary ?? {}) as JsonObj;
  const rawOut = (analysis.raw_output ?? {}) as JsonObj;

  const totalScore = (analysis.primary_score ?? Number(scoreBd.totalScore)) || 0;
  const qualityScore = Number(scoreBd.qualityScore) || 0;
  const outputScore = scoreBd.outputScore != null ? Number(scoreBd.outputScore) : null;
  const consistencyScore =
    scoreBd.consistencyScore != null ? Number(scoreBd.consistencyScore) : null;
  const band = fromRepBand(
    (scoreBd.band as string) ?? (analysis.rep_band as string)
  );

  const confScore = Number(confSum.score) || 0;
  const confLevel = (confSum.level as ConfidenceLevel) ?? "medium";
  const requiresReview = Boolean(
    confSum.requiresReview ?? analysis.manual_review_required
  );
  const confReasons = Array.isArray(confSum.reasons)
    ? (confSum.reasons as string[])
    : [];

  const rawMetricScores = rawOut.metricScores as
    | MovementScoringResult["metricScores"]
    | undefined;

  const metricScores: MovementScoringResult["metricScores"] = rawMetricScores?.length
    ? rawMetricScores
    : metrics.map((m) => {
        const details = (m.details ?? {}) as JsonObj;
        return {
          metricId: m.metric_key,
          label: m.metric_label,
          dimension: (details.dimension as "quality" | "output") ?? "quality",
          score: m.score,
          band: fromRepBand(m.score_band),
          weight: m.weight,
          confidenceScore: Number(details.confidenceScore) || 0,
          rawValue: details.rawValue != null ? Number(details.rawValue) : null,
          unit: details.unit != null ? String(details.unit) : undefined,
        };
      });

  const detectedFaults: DetectedFault[] = faults.map((f) => {
    const faultDef = getFaultById(movementId, f.fault_id);
    const confObj = (f.confidence ?? {}) as JsonObj;
    return {
      faultId: f.fault_id,
      movementId,
      name: faultDef?.name ?? f.fault_id,
      severity: f.severity,
      metricId: faultDef?.metricId ?? "",
      impactScore: 34,
      confidenceScore: Number(confObj.score) || 0,
      observation: f.observation ?? undefined,
    };
  });

  const primaryFaultRow = faults.find((f) => f.is_primary);
  const primaryFault =
    (primaryFaultRow
      ? detectedFaults.find((d) => d.faultId === primaryFaultRow.fault_id)
      : null) ?? null;

  const primaryCueRow = cues.find((c) => c.is_primary);
  const recommendedCues: RecommendedCue[] = cues.map((c) => {
    const cueDef = getCueDefinition(movementId, c.cue_id);
    if (cueDef) {
      return {
        cueId: c.cue_id,
        movementId,
        faultId: cueDef.faultId,
        athleteCue: cueDef.athleteCue,
        shortCue: cueDef.shortCue,
        detailedCue: cueDef.detailedCue,
        coachNote: cueDef.coachNote,
        priority: c.rank,
        reason: c.rationale ?? `Addresses ${c.cue_id}.`,
      };
    }

    // Contract keep-stacking cue (no_material_leak) is not in the movement cue library.
    if (
      c.cue_id === `${movementId}:keep-stacking` ||
      c.cue_id.endsWith(":keep-stacking")
    ) {
      const threshold =
        typeof (scoreBd.leakClassification as JsonObj | undefined)?.threshold ===
        "number"
          ? Number((scoreBd.leakClassification as JsonObj).threshold)
          : null;
      return {
        cueId: c.cue_id,
        movementId,
        faultId: "no_material_leak",
        athleteCue: "Keep stacking this clean shape.",
        shortCue: "Keep stacking.",
        detailedCue:
          "No material mechanical leak was tagged against the movement pass threshold. Repeat the same clean pattern.",
        coachNote:
          threshold != null
            ? `Automated no-material-leak classification: score at or above pass threshold (${threshold}).`
            : "Automated no-material-leak classification.",
        priority: c.rank,
        reason: c.rationale ?? "No material leak detected.",
      };
    }

    return {
      cueId: c.cue_id,
      movementId,
      faultId: "",
      athleteCue: c.cue_id,
      coachNote: "",
      priority: c.rank,
      reason: c.rationale ?? `Addresses ${c.cue_id}.`,
    };
  });

  const primaryCue =
    (primaryCueRow
      ? recommendedCues.find((rc) => rc.cueId === primaryCueRow.cue_id)
      : null) ?? null;

  const leakRaw = scoreBd.leakClassification;
  const leakClassification =
    leakRaw && typeof leakRaw === "object"
      ? ({
          kind: String((leakRaw as JsonObj).kind ?? "ungraded") as
            | "material_leak"
            | "no_material_leak"
            | "ungraded",
          rule: String((leakRaw as JsonObj).rule ?? ""),
          threshold:
            typeof (leakRaw as JsonObj).threshold === "number"
              ? Number((leakRaw as JsonObj).threshold)
              : null,
          evidenceMetricIds: Array.isArray((leakRaw as JsonObj).evidenceMetricIds)
            ? ((leakRaw as JsonObj).evidenceMetricIds as string[])
            : [],
          effectiveScore:
            typeof (leakRaw as JsonObj).effectiveScore === "number"
              ? Number((leakRaw as JsonObj).effectiveScore)
              : null,
        } satisfies MovementScoringResult["leakClassification"])
      : undefined;

  return {
    repId: analysis.rep_capture_id,
    movementId,
    totalScore,
    qualityScore,
    outputScore,
    consistencyScore,
    confidenceScore: confScore,
    confidenceRating: {
      score: confScore,
      level: confLevel,
      requiresReview,
      reasons: confReasons,
    },
    band,
    metricScores,
    detectedFaults,
    recommendedCues,
    primaryFault,
    primaryCue,
    nextAction:
      (analysis.next_action as MovementScoringResult["nextAction"]) ?? "retry",
    provider: analysis.processor ?? "production",
    adapterId: analysis.processor_version ?? "production-v1",
    analyzedAt: analysis.analyzed_at ?? analysis.created_at,
    notes: Array.isArray(rawOut.notes) ? (rawOut.notes as string[]) : [],
    publishedToAthlete: analysis.published_to_athlete,
    leakClassification,
  };
}
