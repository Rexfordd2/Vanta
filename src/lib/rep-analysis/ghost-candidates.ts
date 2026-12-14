/**
 * Lists an athlete's own stored attempts for choosing a Vanta Ghost reference.
 * Read-only: nothing here is written. Callers authorize the subject rep first.
 */

import type { SupabaseTypedClient } from "@/lib/supabase/types";
import { isStoredConfidenceSummaryComplete } from "@/lib/confidence-summary";
import type { GhostCandidate, GhostSubject } from "@/lib/ghost/references";

const MAX_CANDIDATES = 200;

function str(v: unknown): string | null {
  return typeof v === "string" && v.length ? v : null;
}

function trainingGame(meta: Record<string, unknown>): { challengeId: string | null; arenaGame: string | null } {
  const tg = meta.trainingGame;
  if (tg && typeof tg === "object") {
    const o = tg as Record<string, unknown>;
    return { challengeId: str(o.challengeId), arenaGame: str(o.arenaGame) };
  }
  return { challengeId: null, arenaGame: null };
}

export interface GhostCandidateList {
  subject: GhostSubject;
  candidates: GhostCandidate[];
}

/** The subject rep plus the same athlete's attempts of the same movement, newest first. */
export async function loadGhostCandidates(client: SupabaseTypedClient, subjectRepId: string): Promise<GhostCandidateList | null> {
  const { data: subjectRow } = await client
    .from("rep_captures")
    .select("id, athlete_id, session_id, movement_id, captured_at, camera_angle, upload_metadata")
    .eq("id", subjectRepId)
    .maybeSingle();
  if (!subjectRow) return null;
  const subjectMeta = (subjectRow.upload_metadata ?? {}) as Record<string, unknown>;
  const subject: GhostSubject = {
    repId: subjectRow.id,
    capturedAt: subjectRow.captured_at,
    sessionId: subjectRow.session_id ?? null,
    movementId: subjectRow.movement_id ?? null,
    cameraAngle: subjectRow.camera_angle ?? null,
    retryOfRepId: str(subjectMeta.retryOfRepId),
    ...trainingGame(subjectMeta),
  };

  let q = client
    .from("rep_captures")
    .select("id, session_id, movement_id, captured_at, camera_angle, upload_metadata, video_path, analysis_status")
    .eq("athlete_id", subjectRow.athlete_id)
    .neq("id", subjectRow.id)
    .order("captured_at", { ascending: false })
    .limit(MAX_CANDIDATES);
  q = subject.movementId ? q.eq("movement_id", subject.movementId) : q.is("movement_id", null);
  const { data: rows } = await q;
  if (!rows?.length) return { subject, candidates: [] };

  const { data: analyses } = await client
    .from("rep_analyses")
    .select("rep_capture_id, primary_score, raw_output, confidence_summary, manual_review_required")
    .in("rep_capture_id", rows.map((r) => r.id));
  const byRep = new Map((analyses ?? []).map((a) => [a.rep_capture_id, a]));

  const candidates = rows.map((r): GhostCandidate => {
    const meta = (r.upload_metadata ?? {}) as Record<string, unknown>;
    const a = byRep.get(r.id);
    const raw = (a?.raw_output ?? {}) as Record<string, unknown>;
    const ms = raw.movementScore && typeof raw.movementScore === "object" ? (raw.movementScore as Record<string, unknown>) : null;
    const scoreRaw = ms && typeof ms.total === "number" ? ms.total : typeof a?.primary_score === "number" ? a.primary_score : null;
    const confidenceLevel = isStoredConfidenceSummaryComplete(a?.confidence_summary)
      ? ((a!.confidence_summary as { level?: string }).level ?? null)
      : null;
    return {
      repId: r.id,
      capturedAt: r.captured_at,
      sessionId: r.session_id ?? null,
      movementId: r.movement_id ?? null,
      cameraAngle: r.camera_angle ?? null,
      hasVideo: Boolean(r.video_path),
      storedScore: scoreRaw != null && Number.isFinite(Number(scoreRaw)) ? Number(scoreRaw) : null,
      confidenceLevel,
      requiresCoachReview: a?.manual_review_required === true || r.analysis_status === "needs_review",
      retryOfRepId: str(meta.retryOfRepId),
      ...trainingGame(meta),
    };
  });
  return { subject, candidates };
}
