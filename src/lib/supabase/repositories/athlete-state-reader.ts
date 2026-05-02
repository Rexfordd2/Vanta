/**
 * Athlete State Reader
 *
 * Reads a real authenticated athlete's data from Supabase and
 * normalizes it into the DemoAthleteState shape so all existing
 * utility functions (getTodayFocus, getMovementProgress, etc.)
 * work without modification outside demo mode.
 */

import type {
  DetectedFaultRecord,
  MetricScoreRecord,
  RecommendedCueRecord,
  RepAnalysisRecord,
  SupabaseTypedClient,
} from "../types";
import type {
  DemoAthleteState,
  DemoRepRecord,
  DemoSessionRecord,
} from "@/lib/demo-athlete-session";
import type { AnalysisCameraAngle } from "@/types/analysis";
import { MovementIdSchema, type MovementId } from "@/types/movements";
import type { Mission, MissionStatus, MissionType } from "@/types/missions";
import { assertSupabaseResult } from "./shared";
import { reconstructScoringResultFromBundle } from "./coach-analysis-reconstructor";

type JsonObj = Record<string, unknown>;

function parseMovementId(value: string): MovementId | null {
  const parsed = MovementIdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// ─── Mission reconstruction ───────────────────────────────────────────────────

interface DbMissionRow {
  id: string;
  movement_id: string;
  goal_type: string;
  status: string;
  title: string;
  description: string | null;
  target_score: number | null;
  due_at: string | null;
  completed_at: string | null;
  config: unknown;
  created_at: string;
}

function dbMissionToMission(row: DbMissionRow): Mission {
  const config = (row.config ?? {}) as JsonObj;
  const movementId = parseMovementId(row.movement_id) ?? "first-step-acceleration";
  const goalTypeToMissionType: Record<string, MissionType> = {
    score_target: "threshold",
    consistency: "technique",
    volume: "technique",
    review: "review",
  };
  const dbStatusToMissionStatus: Record<string, MissionStatus> = {
    assigned: "pending",
    in_progress: "in-progress",
    completed: "complete",
    expired: "expired",
  };

  const expiresAt =
    row.due_at ??
    new Date(new Date(row.created_at).getTime() + 48 * 60 * 60 * 1000).toISOString();

  return {
    id: row.id,
    movementId,
    type: goalTypeToMissionType[row.goal_type] ?? "threshold",
    title: row.title,
    description: row.description ?? "",
    targetScore: row.target_score ?? 70,
    status: dbStatusToMissionStatus[row.status] ?? "pending",
    assignedAt: row.created_at,
    expiresAt,
    completedAt: row.completed_at ?? undefined,
    basedOnRepId: config.basedOnRepId != null ? String(config.basedOnRepId) : undefined,
    primaryFaultId:
      config.primaryFaultId != null ? String(config.primaryFaultId) : undefined,
    primaryCueId:
      config.primaryCueId != null ? String(config.primaryCueId) : undefined,
  };
}

// ─── Main reader ──────────────────────────────────────────────────────────────

/**
 * Reads all data for a real authenticated athlete from Supabase and returns
 * it in the DemoAthleteState shape so all existing utility functions work.
 *
 * Returns null when no sessions exist yet (new athlete with no history).
 */
export async function readAthleteStateFromDb(
  client: SupabaseTypedClient,
  athleteId: string
): Promise<DemoAthleteState | null> {
  // ── 1. Profile ──────────────────────────────────────────────────────────────
  const [profileRes, athleteProfileRes] = await Promise.all([
    client.from("profiles").select("*").eq("id", athleteId).maybeSingle(),
    client.from("athlete_profiles").select("*").eq("id", athleteId).maybeSingle(),
  ]);

  const profile = assertSupabaseResult(profileRes.data, profileRes.error, "profile");
  const athleteProfile = assertSupabaseResult(
    athleteProfileRes.data,
    athleteProfileRes.error,
    "athlete_profile"
  );

  // ── 2. Sessions ─────────────────────────────────────────────────────────────
  const { data: sessionRows, error: sessionError } = await client
    .from("sessions")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: true });

  assertSupabaseResult(sessionRows ?? [], sessionError, "sessions");

  if (!sessionRows || sessionRows.length === 0) {
    return null;
  }

  const sessionIds = sessionRows.map((s) => s.id);

  // ── 3. Rep captures ─────────────────────────────────────────────────────────
  const { data: captureRows, error: captureError } = await client
    .from("rep_captures")
    .select("*")
    .eq("athlete_id", athleteId)
    .in("session_id", sessionIds)
    .order("captured_at", { ascending: true });

  assertSupabaseResult(captureRows ?? [], captureError, "rep_captures");

  const captureIds = (captureRows ?? []).map((r) => r.id);

  // ── 4. Rep analyses ──────────────────────────────────────────────────────────
  const { data: analysisRows, error: analysisError } = captureIds.length
    ? await client
        .from("rep_analyses")
        .select("*")
        .in("rep_capture_id", captureIds)
    : { data: [] as RepAnalysisRecord[], error: null };

  assertSupabaseResult(analysisRows ?? [], analysisError, "rep_analyses");

  const analysisIds = (analysisRows ?? []).map((a) => a.id);

  // ── 5. Child metric/fault/cue rows ───────────────────────────────────────────
  const [metricsRes, faultsRes, cuesRes] = analysisIds.length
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
        { data: [] as MetricScoreRecord[], error: null },
        { data: [] as DetectedFaultRecord[], error: null },
        { data: [] as RecommendedCueRecord[], error: null },
      ];

  assertSupabaseResult(metricsRes.data ?? [], metricsRes.error, "metric_scores");
  assertSupabaseResult(faultsRes.data ?? [], faultsRes.error, "detected_faults");
  assertSupabaseResult(cuesRes.data ?? [], cuesRes.error, "recommended_cues");

  // ── 6. Coach reviews ─────────────────────────────────────────────────────────
  const { data: reviewRows, error: reviewError } = captureIds.length
    ? await client
        .from("coach_reviews")
        .select("*")
        .eq("athlete_id", athleteId)
        .in("rep_capture_id", captureIds)
        .order("reviewed_at", { ascending: false })
    : { data: [], error: null };

  assertSupabaseResult(reviewRows ?? [], reviewError, "coach_reviews");

  // ── 7. Active missions ───────────────────────────────────────────────────────
  const { data: missionRows, error: missionError } = await client
    .from("missions")
    .select("*")
    .eq("athlete_id", athleteId)
    .in("status", ["assigned", "in_progress"])
    .order("created_at", { ascending: false })
    .limit(4);

  assertSupabaseResult(missionRows ?? [], missionError, "missions");

  // ── 8. Build lookup maps ─────────────────────────────────────────────────────

  const analysisByCapture = new Map<string, RepAnalysisRecord>(
    (analysisRows ?? []).map((a) => [a.rep_capture_id, a])
  );

  const metricsByAnalysis = new Map<string, MetricScoreRecord[]>();
  for (const m of metricsRes.data ?? []) {
    const list = metricsByAnalysis.get(m.rep_analysis_id) ?? [];
    list.push(m);
    metricsByAnalysis.set(m.rep_analysis_id, list);
  }

  const faultsByAnalysis = new Map<string, DetectedFaultRecord[]>();
  for (const f of faultsRes.data ?? []) {
    const list = faultsByAnalysis.get(f.rep_analysis_id) ?? [];
    list.push(f);
    faultsByAnalysis.set(f.rep_analysis_id, list);
  }

  const cuesByAnalysis = new Map<string, RecommendedCueRecord[]>();
  for (const c of cuesRes.data ?? []) {
    const list = cuesByAnalysis.get(c.rep_analysis_id) ?? [];
    list.push(c);
    cuesByAnalysis.set(c.rep_analysis_id, list);
  }

  // Latest coach review per rep capture (most recent wins)
  const reviewByCapture = new Map<
    string,
    NonNullable<typeof reviewRows>[number]
  >();
  for (const r of (reviewRows ?? []).slice().reverse()) {
    reviewByCapture.set(r.rep_capture_id, r);
  }

  // Latest active mission per movement
  const missionByMovement = new Map<string, DbMissionRow>();
  for (const m of [...(missionRows ?? [])].reverse()) {
    if (!parseMovementId(m.movement_id)) {
      continue;
    }
    missionByMovement.set(m.movement_id, m as DbMissionRow);
  }

  // ── 9. Build DemoRepRecord[] ─────────────────────────────────────────────────

  const reps: DemoRepRecord[] = [];

  for (const capture of captureRows ?? []) {
    const analysis = analysisByCapture.get(capture.id);
    if (!analysis) continue;
    const movementId = parseMovementId(capture.movement_id);
    if (!movementId) continue;

    const metrics = metricsByAnalysis.get(analysis.id) ?? [];
    const faults = faultsByAnalysis.get(analysis.id) ?? [];
    const cues = cuesByAnalysis.get(analysis.id) ?? [];

    const result = reconstructScoringResultFromBundle(analysis, metrics, faults, cues);

    const uploadMeta = (capture.upload_metadata ?? {}) as JsonObj;
    const review = reviewByCapture.get(capture.id);
    const reviewPayload = review ? ((review.review_payload ?? {}) as JsonObj) : null;
    const isApproved = reviewPayload?.status === "approved";

    reps.push({
      repId: capture.id,
      sessionId: capture.session_id,
      movementId,
      createdAt: capture.captured_at,
      source:
        (uploadMeta.source as DemoRepRecord["source"]) ?? "upload",
      cameraAngle:
        (capture.camera_angle as AnalysisCameraAngle) ??
        (uploadMeta.cameraAngle as AnalysisCameraAngle) ??
        "side",
      analysisMode: "seeded",
      retryOfRepId:
        uploadMeta.retryOfRepId != null ? String(uploadMeta.retryOfRepId) : null,
      result,
      coachValidatedAt: isApproved ? review!.reviewed_at : null,
      coachValidatedBy: isApproved
        ? (reviewPayload!.coachName as string | null) ?? null
        : null,
    });
  }

  // ── 10. Build DemoSessionRecord[] ───────────────────────────────────────────

  const repsBySession = new Map<string, string[]>();
  for (const rep of reps) {
    const list = repsBySession.get(rep.sessionId) ?? [];
    list.push(rep.repId);
    repsBySession.set(rep.sessionId, list);
  }

  const sessions: DemoSessionRecord[] = [];
  for (const s of sessionRows) {
    const movementId = parseMovementId(s.movement_id);
    if (!movementId) {
      continue;
    }
    const movementMission = missionByMovement.get(s.movement_id);
    sessions.push({
      sessionId: s.id,
      movementId,
      startedAt: s.started_at ?? s.created_at,
      finishedAt: s.ended_at,
      repIds: repsBySession.get(s.id) ?? [],
      mission: movementMission
        ? dbMissionToMission(movementMission)
        : undefined,
    });
  }

  // ── 11. Determine currentSessionId ──────────────────────────────────────────

  const openSession =
    sessions.find(
      (s) => s.finishedAt === null
    ) ?? null;

  const lastRep = reps.at(-1);
  const lastMovementId: MovementId =
    lastRep?.movementId ??
    openSession?.movementId ??
    "first-step-acceleration";

  // ── 12. Assemble final state ─────────────────────────────────────────────────

  const displayName =
    athleteProfile?.display_name ?? profile?.full_name ?? "Athlete";
  const sport = athleteProfile?.primary_sport ?? "Team";

  return {
    version: 1,
    athleteName: displayName,
    athleteTag: sport,
    lastMovementId,
    currentSessionId: openSession?.sessionId ?? null,
    sessions,
    reps,
  };
}
