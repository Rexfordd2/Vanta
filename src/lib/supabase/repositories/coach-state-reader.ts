/**
 * Coach State Reader
 *
 * Reads a real authenticated coach's workspace data from Supabase and
 * normalizes it into the CoachWorkspaceState shape so all existing
 * utility functions (getDashboardData, getInsightsData, etc.) work
 * without modification outside demo mode.
 */

import type { SupabaseTypedClient } from "../types";
import type {
  CoachAthleteProfile,
  CoachChallengeAttemptRecord,
  CoachMissionRecord,
  CoachMissionState,
  CoachRepRecord,
  CoachReviewDecision,
  CoachWorkspaceState,
} from "@/lib/coach-workspace";
import type { MovementScoringResult, AnalysisCameraAngle } from "@/types/analysis";
import {
  MovementIdSchema,
  type MovementId,
} from "@/types/movements";
import type { LoadInput } from "@/types/load-input";
import { assertSupabaseResult } from "./shared";
import { reconstructScoringResultFromBundle } from "./coach-analysis-reconstructor";
import { getVelocityMetricsFromRawOutput } from "@/lib/analysis/velocity-provider";
import { normalizeExerciseType } from "@/lib/analysis/exercises";
import { normalizeCoachingNote } from "@/lib/coach/coaching-note-normalizer";
import { listChallengeAttemptsForAthletes } from "@/lib/supabase/repositories/challenge-attempts";

// ─── GoalStatus → CoachMissionState bridge ────────────────────────────────────

function dbStatusToCoachState(status: string): CoachMissionState {
  if (status === "in_progress") return "in_progress";
  if (status === "completed") return "completed";
  return "assigned";
}

function normalizeLoadInput(input: unknown): LoadInput {
  if (!input || typeof input !== "object") {
    return { value: null, unit: null, isBodyweight: false, notes: null };
  }
  const row = input as Record<string, unknown>;
  return {
    value:
      typeof row.value === "number" && Number.isFinite(row.value)
        ? Number(row.value)
        : null,
    unit: row.unit === "lb" || row.unit === "kg" ? row.unit : null,
    isBodyweight: row.isBodyweight === true,
    notes: typeof row.notes === "string" && row.notes.trim().length > 0 ? row.notes.trim() : null,
  };
}

const LEGACY_MOVEMENT_ID_ALIASES: Record<string, MovementId> = {
  "smoke-first-step": "first-step-acceleration",
};

export function normalizeCoachMovementId(value: unknown): MovementId {
  if (typeof value === "string") {
    const trimmed = value.trim();
    const canonical = MovementIdSchema.safeParse(trimmed);
    if (canonical.success) {
      return canonical.data;
    }
    const alias = LEGACY_MOVEMENT_ID_ALIASES[trimmed];
    if (alias) {
      return alias;
    }
    const lower = trimmed.toLowerCase();
    if (lower.includes("first-step")) return "first-step-acceleration";
    if (lower.includes("sprint")) return "sprint-mechanics";
    if (lower.includes("jump")) return "basic-jump-takeoff";
    if (lower.includes("landing")) return "landing-mechanics";
  }
  return "first-step-acceleration";
}

// ─── Main reader ──────────────────────────────────────────────────────────────

/**
 * Reads the coach workspace state from Supabase.
 *
 * Returns null if the coach has no active `team_coaches` assignment.
 * When the coach has teams but no athletes yet, returns a workspace with empty
 * `athletes`, `reps`, etc., preserving coach and team labels.
 */
export async function readCoachStateFromDb(
  client: SupabaseTypedClient,
  coachId: string
): Promise<CoachWorkspaceState | null> {
  type JsonObj = Record<string, unknown>;

  // ── 1. Coach profile ────────────────────────────────────────────────────────
  const [profileRes, coachProfileRes] = await Promise.all([
    client.from("profiles").select("*").eq("id", coachId).maybeSingle(),
    client.from("coach_profiles").select("*").eq("id", coachId).maybeSingle(),
  ]);

  const coachProfile = assertSupabaseResult(
    profileRes.data,
    profileRes.error,
    "coach_profile"
  );
  const coachProfileExtra = assertSupabaseResult(
    coachProfileRes.data,
    coachProfileRes.error,
    "coach_profile_extra"
  );

  // ── 2. Team memberships for this coach ───────────────────────────────────────
  const { data: coachTeams, error: coachTeamsError } = await client
    .from("team_coaches")
    .select("*")
    .eq("coach_id", coachId)
    .eq("is_active", true);

  assertSupabaseResult(coachTeams ?? [], coachTeamsError, "coach_teams");

  const teamIds = (coachTeams ?? []).map((t) => t.team_id);

  if (teamIds.length === 0) {
    return null;
  }

  // ── 3. Athletes on those teams ───────────────────────────────────────────────
  const [teamAthletesRes, teamsRes] = await Promise.all([
    client
      .from("team_athletes")
      .select("*")
      .in("team_id", teamIds)
      .eq("is_active", true),
    client.from("teams").select("*").in("id", teamIds),
  ]);

  const teamAthleteRows = assertSupabaseResult(
    teamAthletesRes.data ?? [],
    teamAthletesRes.error,
    "team_athletes"
  );
  const teamRows = assertSupabaseResult(
    teamsRes.data ?? [],
    teamsRes.error,
    "teams"
  );

  const athleteIds = [...new Set(teamAthleteRows.map((r) => r.athlete_id))];

  if (athleteIds.length === 0) {
    const teamName = teamRows[0]?.name ?? "Team";
    const coachNm = coachProfile?.full_name ?? "Coach";
    const org = coachProfileExtra?.organization_name;
    return {
      version: 1,
      coachName: org ? `${coachNm} — ${org}` : coachNm,
      teamName,
      athletes: [],
      reps: [],
      challengeAttempts: [],
      missions: [],
      reviews: {},
      athleteNotes: {},
    };
  }

  const challengeAttemptRows = await listChallengeAttemptsForAthletes(
    client,
    athleteIds
  );

  // ── 4. Athlete profiles ──────────────────────────────────────────────────────
  const [profilesRes, athleteProfilesRes] = await Promise.all([
    client.from("profiles").select("*").in("id", athleteIds),
    client.from("athlete_profiles").select("*").in("id", athleteIds),
  ]);

  const profileRows = assertSupabaseResult(
    profilesRes.data ?? [],
    profilesRes.error,
    "profiles"
  );
  const athleteProfileRows = assertSupabaseResult(
    athleteProfilesRes.data ?? [],
    athleteProfilesRes.error,
    "athlete_profiles"
  );

  // ── 5. Rep captures for all athletes ────────────────────────────────────────
  const { data: captureRows, error: captureError } = await client
    .from("rep_captures")
    .select("*")
    .in("athlete_id", athleteIds)
    .order("captured_at", { ascending: false })
    .limit(200); // coach reviews recent reps — cap for performance

  assertSupabaseResult(captureRows ?? [], captureError, "rep_captures");

  const captureIds = (captureRows ?? []).map((r) => r.id);

  // ── 6. Rep analyses + children ───────────────────────────────────────────────
  const [analysisRes, metricsRes, faultsRes, cuesRes] = captureIds.length
    ? await Promise.all([
        client.from("rep_analyses").select("*").in("rep_capture_id", captureIds),
        client
          .from("metric_scores")
          .select("*")
          .in(
            "rep_analysis_id",
            captureIds.map((id) => id) // placeholder; updated below
          )
          .limit(0), // metrics fetched after we get analysis IDs
        client
          .from("detected_faults")
          .select("*")
          .in("rep_analysis_id", [] as string[])
          .limit(0),
        client
          .from("recommended_cues")
          .select("*")
          .in("rep_analysis_id", [] as string[])
          .limit(0),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ];

  // Suppress unused
  void metricsRes;
  void faultsRes;
  void cuesRes;

  const analysisRows = assertSupabaseResult(
    (analysisRes as { data: unknown[] | null; error: null | Error }).data ?? [],
    (analysisRes as { data: unknown[] | null; error: null | Error }).error,
    "rep_analyses"
  );

  const analysisIds = (analysisRows as { id: string }[]).map((a) => a.id);

  const [allMetricsRes, allFaultsRes, allCuesRes] = analysisIds.length
    ? await Promise.all([
        client.from("metric_scores").select("*").in("rep_analysis_id", analysisIds),
        client
          .from("detected_faults")
          .select("*")
          .in("rep_analysis_id", analysisIds)
          .order("is_primary", { ascending: false }),
        client
          .from("recommended_cues")
          .select("*")
          .in("rep_analysis_id", analysisIds)
          .order("rank", { ascending: true }),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ];

  assertSupabaseResult(allMetricsRes.data ?? [], allMetricsRes.error, "metrics");
  assertSupabaseResult(allFaultsRes.data ?? [], allFaultsRes.error, "faults");
  assertSupabaseResult(allCuesRes.data ?? [], allCuesRes.error, "cues");

  // ── 7. Coach reviews ──────────────────────────────────────────────────────────
  const { data: reviewRows, error: reviewError } = captureIds.length
    ? await client
        .from("coach_reviews")
        .select("*")
        .eq("coach_id", coachId)
        .in("rep_capture_id", captureIds)
    : { data: [], error: null };

  assertSupabaseResult(reviewRows ?? [], reviewError, "coach_reviews");

  // ── 8. Missions ───────────────────────────────────────────────────────────────
  const { data: missionRows, error: missionError } = await client
    .from("missions")
    .select("*")
    .eq("coach_id", coachId)
    .in("athlete_id", athleteIds)
    .order("created_at", { ascending: false });

  assertSupabaseResult(missionRows ?? [], missionError, "missions");

  // ── 9. Build lookup maps ──────────────────────────────────────────────────────

  const teamById = new Map(teamRows.map((t) => [t.id, t]));
  const profileById = new Map(profileRows.map((p) => [p.id, p]));
  const athleteProfileById = new Map(athleteProfileRows.map((p) => [p.id, p]));

  // Athlete → team (take first team for athlete)
  const athleteTeamId = new Map<string, string>();
  for (const ta of teamAthleteRows) {
    if (!athleteTeamId.has(ta.athlete_id)) {
      athleteTeamId.set(ta.athlete_id, ta.team_id);
    }
  }

  // Analysis index
  type AnalysisRow = (typeof analysisRows)[0] & {
    id: string;
    rep_capture_id: string;
    movement_id: string;
    status: string;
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
  };

  const analysisByCapture = new Map<string, AnalysisRow>(
    (analysisRows as AnalysisRow[]).map((a) => [a.rep_capture_id, a])
  );

  const metricsByAnalysis = new Map<string, NonNullable<typeof allMetricsRes.data>[number][]>();
  for (const m of allMetricsRes.data ?? []) {
    const list = metricsByAnalysis.get(m.rep_analysis_id) ?? [];
    list.push(m);
    metricsByAnalysis.set(m.rep_analysis_id, list);
  }

  const faultsByAnalysis = new Map<string, NonNullable<typeof allFaultsRes.data>[number][]>();
  for (const f of allFaultsRes.data ?? []) {
    const list = faultsByAnalysis.get(f.rep_analysis_id) ?? [];
    list.push(f);
    faultsByAnalysis.set(f.rep_analysis_id, list);
  }

  const cuesByAnalysis = new Map<string, NonNullable<typeof allCuesRes.data>[number][]>();
  for (const c of allCuesRes.data ?? []) {
    const list = cuesByAnalysis.get(c.rep_analysis_id) ?? [];
    list.push(c);
    cuesByAnalysis.set(c.rep_analysis_id, list);
  }

  // ── 10. Build CoachRepRecord[] ───────────────────────────────────────────────

  const reps: CoachRepRecord[] = [];
  for (const capture of captureRows ?? []) {
    const analysis = analysisByCapture.get(capture.id);
    if (!analysis) continue;
    const movementId = normalizeCoachMovementId(capture.movement_id);
    const analysisMovementId = normalizeCoachMovementId(analysis.movement_id);
    const analysisForReconstruction =
      analysisMovementId === analysis.movement_id
        ? analysis
        : { ...analysis, movement_id: analysisMovementId };

    const metrics = metricsByAnalysis.get(analysis.id) ?? [];
    const faults = faultsByAnalysis.get(analysis.id) ?? [];
    const cues = cuesByAnalysis.get(analysis.id) ?? [];

    const result: MovementScoringResult = reconstructScoringResultFromBundle(
      analysisForReconstruction,
      metrics,
      faults,
      cues
    );

    const uploadMeta = (capture.upload_metadata ?? {}) as JsonObj;
    const rawOutput = (analysis.raw_output ?? {}) as JsonObj;
    const feedbackItems = Array.isArray(rawOutput.feedbackItems)
      ? (rawOutput.feedbackItems as Array<Record<string, unknown>>)
      : [];
    const velocityMetrics = getVelocityMetricsFromRawOutput(rawOutput);
    const exerciseType = normalizeExerciseType(
      uploadMeta.exerciseType,
      movementId
    );
    const movementScoreObject =
      typeof rawOutput.movementScore === "object" && rawOutput.movementScore !== null
        ? (rawOutput.movementScore as Record<string, unknown>)
        : null;
    const movementScore =
      movementScoreObject && typeof movementScoreObject.total === "number"
        ? Number(movementScoreObject.total)
        : result.totalScore;
    const movementScoreLabel =
      movementScoreObject && typeof movementScoreObject.label === "string"
        ? String(movementScoreObject.label)
        : "Solid";
    const topIssue =
      feedbackItems.length > 0 && typeof feedbackItems[0].issueTitle === "string"
        ? String(feedbackItems[0].issueTitle)
        : null;
    const loadInput = normalizeLoadInput(uploadMeta.loadInput ?? rawOutput.loadInput);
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

    reps.push({
      repId: capture.id,
      athleteId: capture.athlete_id,
      movementId,
      createdAt: capture.captured_at,
      cameraAngle:
        (capture.camera_angle as AnalysisCameraAngle) ??
        (uploadMeta.cameraAngle as AnalysisCameraAngle) ??
        "side",
      source: (uploadMeta.source as CoachRepRecord["source"]) ?? "live-upload",
      clipLabel:
        uploadMeta.clipLabel != null ? String(uploadMeta.clipLabel) : "Rep clip",
      result,
      videoPath: capture.video_path ?? null,
      storageBucket: capture.storage_bucket ?? null,
      exerciseType:
        uploadMeta.exerciseType != null
          ? String(uploadMeta.exerciseType)
          : rawOutput.exerciseType != null
            ? String(rawOutput.exerciseType)
            : null,
      loadInput,
      analysisSource:
        typeof rawOutput.analysisSource === "string" ? rawOutput.analysisSource : "heuristic",
      topIssue,
      velocityMetrics,
      coachingNote,
    });
  }

  // ── 11. Build reviews record ─────────────────────────────────────────────────

  const reviews: Record<string, CoachReviewDecision> = {};
  const sortedReviews = [...(reviewRows ?? [])].sort((a, b) =>
    b.reviewed_at.localeCompare(a.reviewed_at)
  );
  for (const review of sortedReviews) {
    if (reviews[review.rep_capture_id]) {
      continue;
    }
    const payload = (review.review_payload ?? {}) as JsonObj;
    const status =
      payload.status === "overridden" ? "overridden" : "approved";
    reviews[review.rep_capture_id] = {
      repId: review.rep_capture_id,
      status,
      reviewedAt: review.reviewed_at,
      correctedScore:
        review.corrected_score != null ? review.corrected_score : undefined,
      correctedFaultId: review.corrected_fault_id ?? undefined,
      correctedCueId: review.corrected_cue_id ?? undefined,
      note: review.notes ?? undefined,
    };
  }

  // ── 12. Build CoachMissionRecord[] ──────────────────────────────────────────

  const missions: CoachMissionRecord[] = (missionRows ?? []).map((m) => {
    const config = (m.config ?? {}) as JsonObj;
    const resultSummary = (m.result_summary ?? {}) as JsonObj;
    const completionRate =
      resultSummary.completionRate != null
        ? Number(resultSummary.completionRate)
        : m.status === "completed"
          ? 100
          : 0;

    return {
      id: m.id,
      athleteId: m.athlete_id,
      movementId: normalizeCoachMovementId(m.movement_id),
      title: m.title,
      description: m.description ?? "",
      targetScore: m.target_score ?? 70,
      status: dbStatusToCoachState(m.status),
      dueAt:
        m.due_at ??
        new Date(new Date(m.created_at).getTime() + 4 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: m.created_at,
      completionRate,
      basedOnRepId:
        config.basedOnRepId != null ? String(config.basedOnRepId) : undefined,
    };
  });

  // ── 13. Build CoachAthleteProfile[] ─────────────────────────────────────────

  const athletes: CoachAthleteProfile[] = athleteIds.flatMap((id) => {
    const profile = profileById.get(id);
    const ap = athleteProfileById.get(id);
    if (!profile || !ap) return [];

    const teamId = athleteTeamId.get(id);
    const team = teamId ? teamById.get(teamId) : null;

    const settings = (ap.settings ?? {}) as JsonObj;

    // Infer primary movement from most recent rep for this athlete
    const latestAthleteRep = reps.find((r) => r.athleteId === id);
    const primaryMovementId =
      settings.primaryMovementId != null
        ? normalizeCoachMovementId(settings.primaryMovementId)
        : latestAthleteRep?.movementId ?? "first-step-acceleration";

    return [
      {
        id,
        name: profile.full_name,
        email: profile.email,
        team: team?.name ?? "Team",
        sport: ap.primary_sport ?? "Sport",
        position:
          settings.position != null ? String(settings.position) : "Athlete",
        classYear:
          ap.graduation_year ?? new Date().getFullYear() + 2,
        primaryMovementId,
        headline:
          settings.headline != null ? String(settings.headline) : "",
        focusLabel:
          settings.focusLabel != null ? String(settings.focusLabel) : "",
      },
    ];
  });

  // ── 14. Athlete notes from athlete_profiles.settings ────────────────────────

  const athleteNotes: Record<string, string> = {};
  for (const ap of athleteProfileRows) {
    const settings = (ap.settings ?? {}) as JsonObj;
    if (settings.coachNote != null) {
      athleteNotes[ap.id] = String(settings.coachNote);
    }
  }

  const challengeAttempts: CoachChallengeAttemptRecord[] = challengeAttemptRows.map((row) => ({
    id: row.id,
    athleteId: row.athlete_id,
    challengeSlug: row.challenge_slug,
    challengeName: row.challenge_name,
    exerciseType: row.exercise_type,
    targetBpm: row.target_bpm,
    rhythmScore: row.rhythm_score,
    tempoAccuracy: row.tempo_accuracy,
    movementScore: row.movement_score,
    fatigueDropPercent: row.fatigue_drop_percent,
    source: row.source,
    confidence: row.confidence,
    createdAt: row.created_at,
  }));

  // ── 15. Assemble workspace ───────────────────────────────────────────────────

  const teamName = teamRows[0]?.name ?? "Team";
  const coachName = coachProfile?.full_name ?? "Coach";
  const org = coachProfileExtra?.organization_name;

  return {
    version: 1,
    coachName: org ? `${coachName} — ${org}` : coachName,
    teamName,
    athletes,
    reps: reps.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    challengeAttempts,
    missions,
    reviews,
    athleteNotes,
  };
}
