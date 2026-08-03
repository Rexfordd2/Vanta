/**
 * Capture submission idempotency + stale queued finalization helpers.
 * Keeps deliberate re-analysis possible while preventing accidental duplicates.
 */

import type { SupabaseTypedClient } from "@/lib/supabase/types";
import type { Json } from "@/lib/supabase/database.types";

/** Max age for reusing a capture with the same client action key. */
export const CLIENT_ACTION_KEY_REUSE_WINDOW_MS = 30 * 60 * 1000;

/** Queued captures without a video stamp older than this are terminal-failed. */
export const STALE_QUEUED_WITHOUT_VIDEO_MS = 15 * 60 * 1000;

export function isValidClientActionKey(key: unknown): key is string {
  return typeof key === "string" && /^[a-zA-Z0-9_-]{8,128}$/.test(key);
}

/**
 * Find an in-window capture for the same athlete + clientActionKey.
 * Returns the newest matching row id or null.
 */
export async function findCaptureByClientActionKey(
  supabase: SupabaseTypedClient,
  athleteId: string,
  clientActionKey: string
): Promise<{ id: string; analysis_status: string; video_path: string | null } | null> {
  if (!isValidClientActionKey(clientActionKey)) return null;

  const since = new Date(Date.now() - CLIENT_ACTION_KEY_REUSE_WINDOW_MS).toISOString();
  const { data, error } = await supabase
    .from("rep_captures")
    .select("id, analysis_status, video_path, upload_metadata, created_at")
    .eq("athlete_id", athleteId)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error || !data?.length) return null;

  for (const row of data) {
    const meta = (row.upload_metadata ?? {}) as Record<string, unknown>;
    if (meta.clientActionKey === clientActionKey) {
      return {
        id: row.id,
        analysis_status: row.analysis_status,
        video_path: row.video_path,
      };
    }
  }
  return null;
}

/**
 * Mark stale queued captures (no video) as failed for this athlete.
 * Returns the number of rows updated. Never deletes rows.
 */
export async function finalizeStaleQueuedCapturesForAthlete(
  supabase: SupabaseTypedClient,
  athleteId: string,
  opts?: { olderThanMs?: number; now?: Date }
): Promise<number> {
  const olderThanMs = opts?.olderThanMs ?? STALE_QUEUED_WITHOUT_VIDEO_MS;
  const now = opts?.now ?? new Date();
  const cutoff = new Date(now.getTime() - olderThanMs).toISOString();

  const { data, error } = await supabase
    .from("rep_captures")
    .select("id, upload_metadata, created_at, video_path, analysis_status")
    .eq("athlete_id", athleteId)
    .eq("analysis_status", "queued")
    .is("video_path", null)
    .lt("created_at", cutoff)
    .limit(50);

  if (error || !data?.length) return 0;

  let updated = 0;
  for (const row of data) {
    const prevMeta = (row.upload_metadata ?? {}) as Record<string, unknown>;
    const merged: Json = {
      ...prevMeta,
      staleQueuedFinalizedAt: now.toISOString(),
      poseExtractionCategory: "stale_queued_without_video",
    };
    const { error: updErr } = await supabase
      .from("rep_captures")
      .update({
        analysis_status: "failed",
        upload_error:
          "Upload did not finish. Submit the clip again — no score was created.",
        upload_metadata: merged,
      })
      .eq("id", row.id)
      .eq("athlete_id", athleteId)
      .eq("analysis_status", "queued");

    if (!updErr) updated += 1;
  }
  return updated;
}

/** True when a queued capture has no video and should not stay open forever. */
export function shouldFinalizeQueuedWithoutVideo(input: {
  analysisStatus: string;
  videoPath: string | null | undefined;
  createdAt: string;
  olderThanMs?: number;
  nowMs?: number;
}): boolean {
  if (input.analysisStatus !== "queued") return false;
  if (input.videoPath) return false;
  const created = Date.parse(input.createdAt);
  if (!Number.isFinite(created)) return false;
  const olderThanMs = input.olderThanMs ?? STALE_QUEUED_WITHOUT_VIDEO_MS;
  const nowMs = input.nowMs ?? Date.now();
  return nowMs - created >= olderThanMs;
}
