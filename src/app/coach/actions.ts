"use server";

/**
 * Coach — Server Actions
 *
 * All mutations that persist to Supabase for the coach workspace.
 * Called only in production mode (FLAGS.demoMode === false).
 */

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSessionRole } from "@/lib/auth/session-role";
import { assignMissionFromRep } from "@/modules/missions";
import { getScoringModel } from "@/modules/scoring-models";
import {
  createCoachReview,
  listRepCoachReviews,
} from "@/lib/supabase/repositories/reviews";
import {
  createMission,
  updateMission,
  listAthleteMissions,
} from "@/lib/supabase/repositories/missions";
import {
  createCoachComment,
  listRepCoachComments,
} from "@/lib/supabase/repositories/coach-comments";
import { readCoachStateFromDb } from "@/lib/supabase/repositories/coach-state-reader";
import { reconstructScoringResultFromBundle } from "@/lib/supabase/repositories/coach-analysis-reconstructor";
import {
  authorizeCoachRepVideoPlayback,
  loadAuthorizedPoseSamples,
  logPlaybackDiagnostic,
  mintAuthorizedRepVideoSignedUrl,
} from "@/lib/rep-analysis/rep-video-authorization";
import { loadGhostCandidates, type GhostCandidateList } from "@/lib/rep-analysis/ghost-candidates";
import { FLAGS } from "@/config/feature-flags";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { checkRateLimit, RATE_LIMITS } from "@/lib/server/rate-limit";
import type { CoachWorkspaceState } from "@/lib/coach-workspace";
import type { MovementId } from "@/types/movements";
import type { CoachCommentRecord } from "@/lib/supabase/types";

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function getAuthenticatedCoach() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new Error("Not authenticated");
  }

  // Middleware is not authorization — server actions re-check coach role.
  if (getSessionRole(user) !== "coach") {
    throw new Error("Forbidden: coach role required");
  }

  return { user, supabase };
}

// ─── Load coach state ─────────────────────────────────────────────────────────

/**
 * Loads the full coach workspace state from Supabase.
 * Returns null only if the coach has no active team assignment.
 */
export async function loadCoachStateAction(): Promise<CoachWorkspaceState | null> {
  const { user, supabase } = await getAuthenticatedCoach();
  return readCoachStateFromDb(supabase, user.id);
}

// ─── Review decision ──────────────────────────────────────────────────────────

export interface SubmitCoachReviewInput {
  repCaptureId: string;
  athleteId: string;
  status: "approved" | "overridden";
  correctedScore?: number;
  correctedFaultId?: string;
  correctedCueId?: string;
  note?: string;
}

export type SubmitCoachReviewResult =
  | { ok: true }
  | { ok: false; error: string };

async function verifyCoachCanReviewRep(
  supabase: Awaited<ReturnType<typeof getAuthenticatedCoach>>["supabase"],
  coachId: string,
  athleteId: string,
  repCaptureId: string
): Promise<SubmitCoachReviewResult> {
  const { data: capture } = await supabase
    .from("rep_captures")
    .select("id, athlete_id")
    .eq("id", repCaptureId)
    .maybeSingle();

  if (!capture || capture.athlete_id !== athleteId) {
    return { ok: false, error: "Rep not found or does not match this athlete." };
  }

  return verifyCoachCanAccessAthlete(supabase, coachId, athleteId);
}

async function verifyCoachCanAccessAthlete(
  supabase: Awaited<ReturnType<typeof getAuthenticatedCoach>>["supabase"],
  coachId: string,
  athleteId: string
): Promise<SubmitCoachReviewResult> {
  const { data: coachTeams } = await supabase
    .from("team_coaches")
    .select("team_id")
    .eq("coach_id", coachId)
    .eq("is_active", true);

  const teamIds = (coachTeams ?? []).map((team) => team.team_id);
  if (teamIds.length === 0) {
    return { ok: false, error: "You are not assigned to any active team." };
  }

  const { data: membership } = await supabase
    .from("team_athletes")
    .select("id")
    .eq("athlete_id", athleteId)
    .in("team_id", teamIds)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return { ok: false, error: "This athlete is not on your roster." };
  }

  return { ok: true };
}

/**
 * Persists a coach review decision (approve or override) for a rep.
 * Resolves `rep_analysis_id` from `rep_capture_id`, verifies roster access,
 * writes `coach_reviews`, then publishes the analysis to the athlete and
 * aligns `rep_captures.analysis_status`.
 */
export async function submitCoachReviewAction(
  input: SubmitCoachReviewInput
): Promise<SubmitCoachReviewResult> {
  const { user, supabase } = await getAuthenticatedCoach();

  const access = await verifyCoachCanReviewRep(
    supabase,
    user.id,
    input.athleteId,
    input.repCaptureId
  );
  if (!access.ok) return access;

  const { data: analysis, error: analysisError } = await supabase
    .from("rep_analyses")
    .select("id")
    .eq("rep_capture_id", input.repCaptureId)
    .maybeSingle();

  if (analysisError) {
    return { ok: false, error: analysisError.message };
  }
  if (!analysis?.id) {
    return { ok: false, error: "No analysis exists for this rep yet." };
  }

  const repAnalysisId = analysis.id;

  let existing: Awaited<ReturnType<typeof listRepCoachReviews>>;
  try {
    existing = await listRepCoachReviews(supabase, repAnalysisId);
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Unable to load existing reviews.",
    };
  }

  const coachReview = existing[0];

  const reviewPayload = {
    status: input.status,
    coachName:
      (user.user_metadata?.full_name as string | undefined) ??
      user.email ??
      "Coach",
  };

  const reviewedAt = new Date().toISOString();
  const rowPatch = {
    corrected_score:
      input.status === "overridden" ? (input.correctedScore ?? null) : null,
    corrected_fault_id:
      input.status === "overridden" ? (input.correctedFaultId ?? null) : null,
    corrected_cue_id:
      input.status === "overridden" ? (input.correctedCueId ?? null) : null,
    notes: input.note?.trim() ? input.note.trim() : null,
    review_payload: reviewPayload,
    reviewed_at: reviewedAt,
  };

  try {
    if (coachReview) {
      const { error: upErr } = await supabase
        .from("coach_reviews")
        .update(rowPatch)
        .eq("id", coachReview.id);
      if (upErr) return { ok: false, error: upErr.message };
    } else {
      await createCoachReview(supabase, {
        rep_analysis_id: repAnalysisId,
        rep_capture_id: input.repCaptureId,
        athlete_id: input.athleteId,
        coach_id: user.id,
        ...rowPatch,
      });
    }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Unable to save coach review.",
    };
  }

  const { error: pubErr } = await supabase
    .from("rep_analyses")
    .update({
      published_to_athlete: true,
      status: "published",
    })
    .eq("id", repAnalysisId);

  if (pubErr) {
    return { ok: false, error: pubErr.message };
  }

  const { error: capErr } = await supabase
    .from("rep_captures")
    .update({ analysis_status: "published" })
    .eq("id", input.repCaptureId);

  if (capErr) {
    return { ok: false, error: capErr.message };
  }

  return { ok: true };
}

// ─── Mission actions ──────────────────────────────────────────────────────────

export interface UpsertMissionInput {
  athleteId: string;
  movementId: MovementId;
  targetScore?: number;
  title?: string;
  description?: string;
  status?: "assigned" | "in_progress" | "completed";
  basedOnRepCaptureId?: string;
}

/**
 * Creates a new mission or updates the current active mission for an athlete.
 * Uses the latest scored rep for this movement to set the baseline when
 * no targetScore is specified.
 */
export async function upsertMissionAction(input: UpsertMissionInput): Promise<void> {
  const { user, supabase } = await getAuthenticatedCoach();

  const activeMissions = await listAthleteMissions(supabase, input.athleteId);
  const activeForMovement = activeMissions.find(
    (m) =>
      m.movement_id === input.movementId &&
      (m.status === "assigned" || m.status === "in_progress")
  );

  const scoringModel = getScoringModel(input.movementId);

  if (activeForMovement) {
    // Update existing active mission
    const updates: Record<string, unknown> = {};
    if (input.targetScore !== undefined) {
      updates.target_score = Math.max(
        0,
        Math.min(100, Math.round(input.targetScore))
      );
    }
    if (input.title !== undefined) updates.title = input.title;
    if (input.description !== undefined) updates.description = input.description;
    if (input.status !== undefined) {
      updates.status = input.status;
      if (input.status === "completed") {
        updates.completed_at = new Date().toISOString();
        updates.result_summary = { completionRate: 100 };
      }
    }

    await updateMission(
      supabase,
      activeForMovement.id,
      updates as Parameters<typeof updateMission>[2]
    );
  } else {
    // Create new mission — derive from latest rep if available
    let targetScore = input.targetScore ?? scoringModel.trialPassThreshold;
    let title = input.title ?? "Raise the rep standard";
    let description =
      input.description ?? `Hit ${targetScore}+ on a clean rep.`;

    if (input.basedOnRepCaptureId) {
      const { data: analysis } = await supabase
        .from("rep_analyses")
        .select(
          "primary_score, score_breakdown, confidence_summary, raw_output, movement_id"
        )
        .eq("rep_capture_id", input.basedOnRepCaptureId)
        .maybeSingle();

      if (analysis) {
        const { data: faults } = await supabase
          .from("detected_faults")
          .select("*")
          .eq(
            "rep_analysis_id",
            await supabase
              .from("rep_analyses")
              .select("id")
              .eq("rep_capture_id", input.basedOnRepCaptureId)
              .maybeSingle()
              .then((r) => r.data?.id ?? "")
          );

        const result = reconstructScoringResultFromBundle(
          {
            id: "",
            rep_capture_id: input.basedOnRepCaptureId,
            movement_id: analysis.movement_id,
            processor: null,
            processor_version: null,
            primary_score: analysis.primary_score,
            rep_band: null,
            next_action: null,
            manual_review_required: false,
            published_to_athlete: false,
            confidence_summary: analysis.confidence_summary,
            score_breakdown: analysis.score_breakdown,
            raw_output: analysis.raw_output,
            analyzed_at: null,
            created_at: new Date().toISOString(),
          },
          [],
          faults ?? [],
          []
        );

        const derived = assignMissionFromRep(result, new Date().toISOString());
        targetScore = input.targetScore ?? derived.targetScore;
        title = input.title ?? derived.title;
        description = input.description ?? derived.description;
      }
    }

    await createMission(supabase, {
      athlete_id: input.athleteId,
      coach_id: user.id,
      movement_id: input.movementId,
      goal_type: "score_target",
      status: "assigned",
      title,
      description,
      target_score: Math.max(0, Math.min(100, Math.round(targetScore))),
      due_at: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
      config: {
        basedOnRepId: input.basedOnRepCaptureId ?? null,
      },
    });
  }
}

// ─── Rep video URL ────────────────────────────────────────────────────────────

/**
 * Returns a 15-minute signed URL for a rep video owned by an athlete on the
 * authenticated coach's roster. Returns null when:
 *   - The rep has no stored video (video_path is null)
 *   - The athlete is not on this coach's roster
 *   - Storage is not configured or the bucket is missing
 *   - Rate limit exceeded
 *
 * The coach view should render a placeholder for null responses rather than
 * surfacing an error — video may not exist for all reps.
 * Never log the signed URL. Do not CDN-cache this user-specific response.
 */
export async function getRepVideoUrlAction(
  repCaptureId: string
): Promise<string | null> {
  const { user, supabase } = await getAuthenticatedCoach();

  const limit = checkRateLimit(`coach:${user.id}`, RATE_LIMITS.playback);
  if (!limit.allowed) {
    logPlaybackDiagnostic("playback_request_denied", {
      reason: "rate_limited",
      role: "coach",
    });
    return null;
  }

  const decision = await authorizeCoachRepVideoPlayback(
    supabase,
    user.id,
    repCaptureId
  );
  if (!decision.allowed) {
    if (decision.reason === "missing_video") {
      logPlaybackDiagnostic("playback_asset_missing", { role: "coach" });
    } else {
      logPlaybackDiagnostic("playback_request_denied", {
        reason: decision.reason,
        role: "coach",
      });
    }
    return null;
  }

  const minted = await mintAuthorizedRepVideoSignedUrl(supabase, decision);
  if (!minted) {
    logPlaybackDiagnostic("playback_failed", {
      reason: "storage_error",
      role: "coach",
    });
    return null;
  }

  logPlaybackDiagnostic("playback_request_succeeded", { role: "coach" });
  return minted.signedUrl;
}

/**
 * Structured coach playback helper matching the athlete player contract.
 * Prefer this from SecureRepVideoPlayer so error reasons stay typed.
 */
export async function getCoachRepVideoPlaybackAction(
  repCaptureId: string
): Promise<
  | { ok: true; signedUrl: string; expiresInSeconds: number }
  | { ok: false; reason: string }
> {
  const { user, supabase } = await getAuthenticatedCoach();

  const limit = checkRateLimit(`coach:${user.id}`, RATE_LIMITS.playback);
  if (!limit.allowed) {
    logPlaybackDiagnostic("playback_request_denied", {
      reason: "rate_limited",
      role: "coach",
    });
    return { ok: false, reason: "rate_limited" };
  }

  const decision = await authorizeCoachRepVideoPlayback(
    supabase,
    user.id,
    repCaptureId
  );
  if (!decision.allowed) {
    if (decision.reason === "missing_video") {
      logPlaybackDiagnostic("playback_asset_missing", { role: "coach" });
    } else {
      logPlaybackDiagnostic("playback_request_denied", {
        reason: decision.reason,
        role: "coach",
      });
    }
    return { ok: false, reason: decision.reason };
  }

  const minted = await mintAuthorizedRepVideoSignedUrl(supabase, decision);
  if (!minted) {
    logPlaybackDiagnostic("playback_failed", {
      reason: "storage_error",
      role: "coach",
    });
    return { ok: false, reason: "storage_error" };
  }

  logPlaybackDiagnostic("playback_request_succeeded", { role: "coach" });
  return {
    ok: true,
    signedUrl: minted.signedUrl,
    expiresInSeconds: minted.expiresInSeconds,
  };
}

/**
 * Vanta Vision replay for a linked coach (V2, behind FLAGS.v2MotionCapture): signed
 * video URL plus saved pose samples, after the same roster check as playback.
 */
export async function getCoachRepVisionAction(
  repCaptureId: string
): Promise<
  | { ok: true; signedUrl: string; expiresInSeconds: number; poseFrames: LandmarkFrame[] | null }
  | { ok: false; reason: string }
> {
  if (!FLAGS.v2MotionCapture) return { ok: false, reason: "unsupported" };
  const { user, supabase } = await getAuthenticatedCoach();
  const limit = checkRateLimit(`coach:${user.id}`, RATE_LIMITS.playback);
  if (!limit.allowed) return { ok: false, reason: "rate_limited" };
  const decision = await authorizeCoachRepVideoPlayback(supabase, user.id, repCaptureId);
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const minted = await mintAuthorizedRepVideoSignedUrl(supabase, decision);
  if (!minted) return { ok: false, reason: "storage_error" };
  const poseFrames = await loadAuthorizedPoseSamples(supabase, decision);
  return { ok: true, signedUrl: minted.signedUrl, expiresInSeconds: minted.expiresInSeconds, poseFrames };
}

/**
 * The athlete's own comparable attempts, for a coach picking a Vanta Ghost
 * reference (Phase 5, behind the V2 flag). Read-only; the pick isn't saved.
 */
export async function listCoachGhostCandidatesAction(
  repCaptureId: string
): Promise<{ ok: true; list: GhostCandidateList } | { ok: false; reason: string }> {
  if (!FLAGS.v2MotionCapture) return { ok: false, reason: "unsupported" };
  const { user, supabase } = await getAuthenticatedCoach();
  const decision = await authorizeCoachRepVideoPlayback(supabase, user.id, repCaptureId);
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const list = await loadGhostCandidates(supabase, repCaptureId);
  return list ? { ok: true, list } : { ok: false, reason: "not_found" };
}

// ─── Athlete note ─────────────────────────────────────────────────────────────

/**
 * Saves a coach note for an athlete into athlete_profiles.settings.coachNote.
 * Notes are per-athlete, not per-rep — they inform ongoing coaching context.
 */
export async function saveAthleteNoteAction(
  athleteId: string,
  note: string
): Promise<void> {
  const { supabase } = await getAuthenticatedCoach();

  // Read existing settings to do a partial merge
  const { data: existing } = await supabase
    .from("athlete_profiles")
    .select("settings")
    .eq("id", athleteId)
    .maybeSingle();

  const currentSettings =
    (existing?.settings as Record<string, unknown>) ?? {};

  await supabase
    .from("athlete_profiles")
    .update({
      settings: {
        ...currentSettings,
        coachNote: note,
      },
    })
    .eq("id", athleteId);
}

// ─── Rep comments ─────────────────────────────────────────────────────────────

export interface CoachCommentDto {
  id: string;
  repCaptureId: string | null;
  athleteId: string;
  coachId: string;
  body: string;
  createdAt: string;
}

function mapCoachComment(comment: CoachCommentRecord): CoachCommentDto {
  return {
    id: comment.id,
    repCaptureId: comment.rep_capture_id,
    athleteId: comment.athlete_id,
    coachId: comment.coach_id,
    body: comment.body,
    createdAt: comment.created_at,
  };
}

export async function listRepCoachCommentsAction(
  repCaptureId: string,
  athleteId: string
): Promise<CoachCommentDto[]> {
  const { user, supabase } = await getAuthenticatedCoach();
  const access = await verifyCoachCanReviewRep(supabase, user.id, athleteId, repCaptureId);
  if (!access.ok) {
    return [];
  }

  const comments = await listRepCoachComments(supabase, repCaptureId);
  return comments.map(mapCoachComment);
}

export async function listAthleteCoachCommentsAction(
  athleteId: string
): Promise<CoachCommentDto[]> {
  const { user, supabase } = await getAuthenticatedCoach();
  const access = await verifyCoachCanAccessAthlete(supabase, user.id, athleteId);
  if (!access.ok) {
    return [];
  }

  const { data, error } = await supabase
    .from("coach_comments")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error || !data) {
    return [];
  }

  return data.map(mapCoachComment);
}

export async function createRepCoachCommentAction(input: {
  repCaptureId: string;
  athleteId: string;
  body: string;
}): Promise<{ ok: true; comment: CoachCommentDto } | { ok: false; error: string }> {
  const { user, supabase } = await getAuthenticatedCoach();
  const access = await verifyCoachCanReviewRep(
    supabase,
    user.id,
    input.athleteId,
    input.repCaptureId
  );
  if (!access.ok) {
    return access;
  }

  const body = input.body.trim();
  if (!body) {
    return { ok: false, error: "Comment body is required." };
  }
  if (body.length > 2000) {
    return { ok: false, error: "Comment must be 2000 characters or less." };
  }

  try {
    const comment = await createCoachComment(supabase, {
      rep_capture_id: input.repCaptureId,
      athlete_id: input.athleteId,
      coach_id: user.id,
      body,
    });
    return { ok: true, comment: mapCoachComment(comment) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unable to save comment.",
    };
  }
}
