import type {
  DetectedFaultRecord,
  InsertDto,
  MetricScoreRecord,
  PoseFrameRecord,
  RecommendedCueRecord,
  RepAnalysisRecord,
  SessionRecord,
  SessionScoreRecord,
  SupabaseTypedClient,
  TrendScoreRecord,
} from "../types";
import type { MovementId } from "@/types/movements";
import { assertSupabaseResult, assertSupabaseSingleResult } from "./shared";

export interface AnalysisWritePayload {
  analysis: InsertDto<"rep_analyses">;
  metricScores?: InsertDto<"metric_scores">[];
  detectedFaults?: InsertDto<"detected_faults">[];
  recommendedCues?: InsertDto<"recommended_cues">[];
}

export interface AnalysisWriteResult {
  analysis: RepAnalysisRecord;
  metricScores: MetricScoreRecord[];
  detectedFaults: DetectedFaultRecord[];
  recommendedCues: RecommendedCueRecord[];
}

export interface RepAnalysisBundle {
  analysis: RepAnalysisRecord;
  metrics: MetricScoreRecord[];
  faults: DetectedFaultRecord[];
  cues: RecommendedCueRecord[];
}

export async function createSession(
  client: SupabaseTypedClient,
  input: InsertDto<"sessions">
) {
  const { data, error } = await client
    .from("sessions")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to create session");
}

export async function updateSession(
  client: SupabaseTypedClient,
  sessionId: string,
  updates: Partial<InsertDto<"sessions">>
) {
  const { data, error } = await client
    .from("sessions")
    .update(updates)
    .eq("id", sessionId)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to update session");
}

export async function listAthleteSessions(
  client: SupabaseTypedClient,
  athleteId: string
): Promise<SessionRecord[]> {
  const { data, error } = await client
    .from("sessions")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false });

  return assertSupabaseResult(data ?? [], error, "Unable to list sessions");
}

/**
 * Returns the most-recent active session for an athlete + movement, or null
 * if no such session exists.
 */
export async function getActiveSession(
  client: SupabaseTypedClient,
  athleteId: string,
  movementId: string
): Promise<SessionRecord | null> {
  const { data, error } = await client
    .from("sessions")
    .select("*")
    .eq("athlete_id", athleteId)
    .eq("movement_id", movementId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return assertSupabaseResult(data, error, "Unable to query active session");
}

export interface GetOrCreateActiveSessionInput {
  athleteId: string;
  movementId: MovementId;
  /** Defaults to "athlete_app". */
  source?: "athlete_app" | "coach_upload";
}

export interface GetOrCreateActiveSessionResult {
  session: SessionRecord;
  /** True if a new session was created; false if an existing one was reused. */
  created: boolean;
}

/**
 * Finds an open active session for the athlete + movement combination.
 * If none exists, creates one and returns it with `created: true`.
 */
export async function getOrCreateActiveSession(
  client: SupabaseTypedClient,
  input: GetOrCreateActiveSessionInput
): Promise<GetOrCreateActiveSessionResult> {
  const existing = await getActiveSession(client, input.athleteId, input.movementId);
  if (existing) {
    return { session: existing, created: false };
  }

  const session = await createSession(client, {
    athlete_id: input.athleteId,
    movement_id: input.movementId,
    status: "active",
    source: input.source ?? "athlete_app",
    started_at: new Date().toISOString(),
  });

  return { session, created: true };
}

export async function createRepCapture(
  client: SupabaseTypedClient,
  input: InsertDto<"rep_captures">
) {
  const { data, error } = await client
    .from("rep_captures")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to create rep capture");
}

export async function updateRepCapture(
  client: SupabaseTypedClient,
  repCaptureId: string,
  updates: Partial<InsertDto<"rep_captures">>
) {
  const { data, error } = await client
    .from("rep_captures")
    .update(updates)
    .eq("id", repCaptureId)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to update rep capture");
}

/**
 * @deprecated No production writer — browser pose frames are not persisted per-frame in Supabase
 * (see `buildPoseSupplementaryRawPayload` for summary fields on `rep_analyses.raw_output`).
 * Retained so future async workers can optionally batch-insert pose samples.
 */
export async function insertPoseFrames(
  client: SupabaseTypedClient,
  poseFrames: InsertDto<"pose_frames">[]
): Promise<PoseFrameRecord[]> {
  if (poseFrames.length === 0) {
    return [];
  }

  const { data, error } = await client
    .from("pose_frames")
    .insert(poseFrames)
    .select("*");

  return assertSupabaseResult(data ?? [], error, "Unable to insert pose frames");
}

/** Deletes all pose rows for a rep, then inserts replacements (retry-safe reprocessing). */
export async function replacePoseFramesForRep(
  client: SupabaseTypedClient,
  repCaptureId: string,
  poseFrames: Array<Omit<InsertDto<"pose_frames">, "rep_capture_id">>
): Promise<void> {
  const { error: delErr } = await client
    .from("pose_frames")
    .delete()
    .eq("rep_capture_id", repCaptureId);

  if (delErr) {
    throw new Error(`Unable to clear pose frames: ${delErr.message}`);
  }

  if (poseFrames.length === 0) {
    return;
  }

  const rows = poseFrames.map((row) => ({
    ...row,
    rep_capture_id: repCaptureId,
  }));

  const { error: insErr } = await client.from("pose_frames").insert(rows);

  if (insErr) {
    throw new Error(`Unable to insert pose frames: ${insErr.message}`);
  }
}

export async function writeRepAnalysis(
  client: SupabaseTypedClient,
  payload: AnalysisWritePayload
): Promise<AnalysisWriteResult> {
  const captureId = payload.analysis.rep_capture_id;
  if (captureId) {
    const { data: existingAnalysis } = await client
      .from("rep_analyses")
      .select("id")
      .eq("rep_capture_id", captureId)
      .maybeSingle();

    if (existingAnalysis?.id) {
      const { data: review } = await client
        .from("coach_reviews")
        .select("id")
        .eq("rep_analysis_id", existingAnalysis.id)
        .limit(1)
        .maybeSingle();

      if (review?.id) {
        throw new Error(
          "ANALYSIS_IDEMPOTENCY_COACH_REVIEWED: automated write blocked for coach-reviewed analysis"
        );
      }
    }
  }

  const writeAnalysis = () =>
    client
      .from("rep_analyses")
      .upsert(payload.analysis, {
        onConflict: "rep_capture_id",
      })
      .select("*")
      .single();
  let { data: analysis, error: analysisError } = await writeAnalysis();
  if (analysisError && /transaction is aborted|statement timeout/i.test(analysisError.message ?? "")) {
    ({ data: analysis, error: analysisError } = await writeAnalysis());
  }

  const analysisRow = assertSupabaseSingleResult(
    analysis,
    analysisError,
    "Unable to write rep analysis"
  );

  const [metricScores, detectedFaults, recommendedCues] = await Promise.all([
    replaceMetricScores(client, analysisRow.id, payload.metricScores ?? []),
    replaceDetectedFaults(client, analysisRow.id, payload.detectedFaults ?? []),
    replaceRecommendedCues(
      client,
      analysisRow.id,
      payload.recommendedCues ?? []
    ),
  ]);

  return {
    analysis: analysisRow,
    metricScores,
    detectedFaults,
    recommendedCues,
  };
}

export async function replaceMetricScores(
  client: SupabaseTypedClient,
  repAnalysisId: string,
  rows: InsertDto<"metric_scores">[]
): Promise<MetricScoreRecord[]> {
  await client.from("metric_scores").delete().eq("rep_analysis_id", repAnalysisId);

  if (rows.length === 0) {
    return [];
  }

  const normalizedRows = rows.map((row) => ({
    ...row,
    rep_analysis_id: repAnalysisId,
  }));
  const { data, error } = await client
    .from("metric_scores")
    .insert(normalizedRows)
    .select("*");

  return assertSupabaseResult(data ?? [], error, "Unable to write metric scores");
}

export async function replaceDetectedFaults(
  client: SupabaseTypedClient,
  repAnalysisId: string,
  rows: InsertDto<"detected_faults">[]
): Promise<DetectedFaultRecord[]> {
  await client
    .from("detected_faults")
    .delete()
    .eq("rep_analysis_id", repAnalysisId);

  if (rows.length === 0) {
    return [];
  }

  const normalizedRows = rows.map((row) => ({
    ...row,
    rep_analysis_id: repAnalysisId,
  }));
  const { data, error } = await client
    .from("detected_faults")
    .insert(normalizedRows)
    .select("*");

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to write detected faults"
  );
}

export async function replaceRecommendedCues(
  client: SupabaseTypedClient,
  repAnalysisId: string,
  rows: InsertDto<"recommended_cues">[]
): Promise<RecommendedCueRecord[]> {
  await client
    .from("recommended_cues")
    .delete()
    .eq("rep_analysis_id", repAnalysisId);

  if (rows.length === 0) {
    return [];
  }

  const normalizedRows = rows.map((row) => ({
    ...row,
    rep_analysis_id: repAnalysisId,
  }));
  const { data, error } = await client
    .from("recommended_cues")
    .insert(normalizedRows)
    .select("*");

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to write recommended cues"
  );
}

export async function getRepAnalysisBundle(
  client: SupabaseTypedClient,
  repCaptureId: string
): Promise<RepAnalysisBundle | null> {
  const { data: analysis, error: analysisError } = await client
    .from("rep_analyses")
    .select("*")
    .eq("rep_capture_id", repCaptureId)
    .maybeSingle();

  const analysisRow = assertSupabaseResult(
    analysis,
    analysisError,
    "Unable to fetch rep analysis"
  );

  if (!analysisRow) {
    return null;
  }

  const [metrics, faults, cues] = await Promise.all([
    client
      .from("metric_scores")
      .select("*")
      .eq("rep_analysis_id", analysisRow.id)
      .order("metric_key", { ascending: true }),
    client
      .from("detected_faults")
      .select("*")
      .eq("rep_analysis_id", analysisRow.id)
      .order("is_primary", { ascending: false }),
    client
      .from("recommended_cues")
      .select("*")
      .eq("rep_analysis_id", analysisRow.id)
      .order("rank", { ascending: true }),
  ]);

  return {
    analysis: analysisRow,
    metrics: assertSupabaseResult(
      metrics.data ?? [],
      metrics.error,
      "Unable to fetch metric scores"
    ),
    faults: assertSupabaseResult(
      faults.data ?? [],
      faults.error,
      "Unable to fetch detected faults"
    ),
    cues: assertSupabaseResult(
      cues.data ?? [],
      cues.error,
      "Unable to fetch recommended cues"
    ),
  };
}

export async function upsertSessionScore(
  client: SupabaseTypedClient,
  input: InsertDto<"session_scores">
): Promise<SessionScoreRecord> {
  const { data, error } = await client
    .from("session_scores")
    .upsert(input, {
      onConflict: "session_id",
    })
    .select("*")
    .single();

  return assertSupabaseSingleResult(
    data,
    error,
    "Unable to upsert session score"
  );
}

export async function listTrendScores(
  client: SupabaseTypedClient,
  athleteId: string,
  movementId?: string
): Promise<TrendScoreRecord[]> {
  const query = client
    .from("trend_scores")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("trend_date", { ascending: false });

  const scopedQuery = movementId
    ? query.eq("movement_id", movementId)
    : query;
  const { data, error } = await scopedQuery;

  return assertSupabaseResult(data ?? [], error, "Unable to list trend scores");
}
