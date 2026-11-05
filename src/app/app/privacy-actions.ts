"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

/**
 * Privacy / DSAR request actions and athlete-owned video deletion.
 *
 * Account deletion and full data export are queued for operator fulfillment —
 * we do not auto-wipe auth users from the client path (avoids accidental
 * irreversible deletes and incomplete cascade handling).
 */

import { z } from "zod";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getRepVideosBucket } from "@/lib/supabase/env";
import {
  checkRateLimit,
  RATE_LIMITS,
} from "@/lib/server/rate-limit";

export type PrivacyActionResult =
  | { ok: true; message: string; requestId?: string }
  | { ok: false; error: string };

const DeletionRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  confirm: z.literal(true),
});

const ExportRequestSchema = z.object({
  confirm: z.literal(true),
});

const DeleteVideoSchema = z.object({
  repCaptureId: z.string().uuid(),
  confirm: z.literal(true),
});

const DeleteSessionSchema = z.object({
  sessionId: z.string().uuid(),
  confirm: z.literal(true),
});

async function requireUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await readSupabaseUser(supabase);
  if (error || !user) {
    return { ok: false as const, error: "Session expired. Please sign in again." };
  }
  return { ok: true as const, supabase, user };
}

function rateLimitUser(userId: string): PrivacyActionResult | null {
  const limit = checkRateLimit(userId, RATE_LIMITS.privacyRequest);
  if (!limit.allowed) {
    return {
      ok: false,
      error: `Too many privacy requests. Try again in ${limit.retryAfterSec}s.`,
    };
  }
  return null;
}

/**
 * Queue an account deletion request for operator review.
 * Does not immediately delete the auth user or storage objects.
 */
export async function requestAccountDeletionAction(
  formData: FormData
): Promise<PrivacyActionResult> {
  const parsed = DeletionRequestSchema.safeParse({
    reason: String(formData.get("reason") ?? "").trim() || undefined,
    confirm: formData.get("confirm") === "on" || formData.get("confirm") === "true",
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Confirm that you want to request account deletion.",
    };
  }

  const auth = await requireUser();
  if (!auth.ok) return auth;
  const limited = rateLimitUser(auth.user.id);
  if (limited) return limited;

  const { data, error } = await auth.supabase
    .from("privacy_requests")
    .insert({
      requester_id: auth.user.id,
      kind: "account_deletion",
      status: "queued",
      reason: parsed.data.reason ?? null,
      details: { source: "settings" },
    })
    .select("id")
    .single();

  if (error) {
    console.error("[privacy] account deletion request failed:", error.message);
    return {
      ok: false,
      error: "Could not submit deletion request. Try again or contact support.",
    };
  }

  return {
    ok: true,
    requestId: data.id,
    message:
      "Deletion request submitted. An operator will process it; you keep access until then.",
  };
}

/**
 * Queue a data export request (DSAR-style). Operator fulfills offline.
 */
export async function requestDataExportAction(
  formData: FormData
): Promise<PrivacyActionResult> {
  const parsed = ExportRequestSchema.safeParse({
    confirm: formData.get("confirm") === "on" || formData.get("confirm") === "true",
  });
  if (!parsed.success) {
    return { ok: false, error: "Confirm that you want to request a data export." };
  }

  const auth = await requireUser();
  if (!auth.ok) return auth;
  const limited = rateLimitUser(auth.user.id);
  if (limited) return limited;

  const { data, error } = await auth.supabase
    .from("privacy_requests")
    .insert({
      requester_id: auth.user.id,
      kind: "data_export",
      status: "queued",
      details: { source: "settings" },
    })
    .select("id")
    .single();

  if (error) {
    console.error("[privacy] data export request failed:", error.message);
    return {
      ok: false,
      error: "Could not submit export request. Try again or contact support.",
    };
  }

  return {
    ok: true,
    requestId: data.id,
    message:
      "Export request submitted. You will receive instructions through your account contact channel when ready.",
  };
}

/**
 * Athlete-owned video deletion: remove storage object (best-effort) and soft-clear
 * path fields / mark capture deleted in metadata. Also queues a privacy_requests row
 * for audit.
 */
export async function deleteOwnRepVideoAction(
  input: z.infer<typeof DeleteVideoSchema>
): Promise<PrivacyActionResult> {
  const parsed = DeleteVideoSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid video deletion request." };
  }

  const auth = await requireUser();
  if (!auth.ok) return auth;
  const limited = rateLimitUser(auth.user.id);
  if (limited) return limited;

  const { data: row, error: loadError } = await auth.supabase
    .from("rep_captures")
    .select("id, athlete_id, storage_bucket, video_path, thumbnail_path, upload_metadata")
    .eq("id", parsed.data.repCaptureId)
    .eq("athlete_id", auth.user.id)
    .maybeSingle();

  if (loadError || !row) {
    return { ok: false, error: "Video not found or not owned by this account." };
  }

  const bucket = row.storage_bucket || getRepVideosBucket();
  const paths: string[] = [];
  if (row.video_path) paths.push(row.video_path);
  if (row.thumbnail_path) paths.push(row.thumbnail_path);

  if (paths.length > 0) {
    const { error: removeError } = await auth.supabase.storage
      .from(bucket)
      .remove(paths);
    if (removeError) {
      console.error("[privacy] storage remove failed:", removeError.message);
    }
  }

  const prevMeta =
    row.upload_metadata &&
    typeof row.upload_metadata === "object" &&
    !Array.isArray(row.upload_metadata)
      ? (row.upload_metadata as Record<string, unknown>)
      : {};

  const { error: updateError } = await auth.supabase
    .from("rep_captures")
    .update({
      video_path: null,
      thumbnail_path: null,
      analysis_status: "failed",
      upload_error: "Deleted by athlete",
      upload_metadata: {
        ...prevMeta,
        deletedByAthleteAt: new Date().toISOString(),
        videoDeleted: true,
      },
    })
    .eq("id", row.id)
    .eq("athlete_id", auth.user.id);

  if (updateError) {
    console.error("[privacy] rep clear failed:", updateError.message);
    return { ok: false, error: "Could not clear video metadata. Contact support." };
  }

  await auth.supabase.from("privacy_requests").insert({
    requester_id: auth.user.id,
    kind: "video_deletion",
    status: "completed",
    target_rep_capture_id: row.id,
    details: { source: "athlete_delete_own_rep", pathsCleared: paths.length },
    completed_at: new Date().toISOString(),
  });

  return { ok: true, message: "Video removed from your account." };
}

/**
 * Trial/session deletion: athlete may delete their own session row when empty of
 * non-deleted captures, or request cascade clear of session-linked captures'
 * video paths. Conservative: clears video bytes for session captures owned by
 * the athlete; keeps analysis score rows for coach continuity unless empty.
 */
export async function deleteOwnSessionVideosAction(
  input: z.infer<typeof DeleteSessionSchema>
): Promise<PrivacyActionResult> {
  const parsed = DeleteSessionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid session deletion request." };
  }

  const auth = await requireUser();
  if (!auth.ok) return auth;
  const limited = rateLimitUser(auth.user.id);
  if (limited) return limited;

  const { data: session, error: sessionError } = await auth.supabase
    .from("sessions")
    .select("id, athlete_id")
    .eq("id", parsed.data.sessionId)
    .eq("athlete_id", auth.user.id)
    .maybeSingle();

  if (sessionError || !session) {
    return { ok: false, error: "Session not found or not owned by this account." };
  }

  const { data: captures, error: capturesError } = await auth.supabase
    .from("rep_captures")
    .select("id, storage_bucket, video_path, thumbnail_path, upload_metadata")
    .eq("session_id", session.id)
    .eq("athlete_id", auth.user.id);

  if (capturesError) {
    return { ok: false, error: "Could not load session videos." };
  }

  let cleared = 0;
  for (const row of captures ?? []) {
    const bucket = row.storage_bucket || getRepVideosBucket();
    const paths: string[] = [];
    if (row.video_path) paths.push(row.video_path);
    if (row.thumbnail_path) paths.push(row.thumbnail_path);
    if (paths.length > 0) {
      await auth.supabase.storage.from(bucket).remove(paths);
    }
    const prevMeta =
      row.upload_metadata &&
      typeof row.upload_metadata === "object" &&
      !Array.isArray(row.upload_metadata)
        ? (row.upload_metadata as Record<string, unknown>)
        : {};
    const { error } = await auth.supabase
      .from("rep_captures")
      .update({
        video_path: null,
        thumbnail_path: null,
        upload_error: "Deleted with session by athlete",
        upload_metadata: {
          ...prevMeta,
          deletedByAthleteAt: new Date().toISOString(),
          videoDeleted: true,
          sessionVideosCleared: true,
        },
      })
      .eq("id", row.id)
      .eq("athlete_id", auth.user.id);
    if (!error) cleared += 1;
  }

  await auth.supabase.from("privacy_requests").insert({
    requester_id: auth.user.id,
    kind: "video_deletion",
    status: "completed",
    target_session_id: session.id,
    details: { source: "athlete_delete_session_videos", cleared },
    completed_at: new Date().toISOString(),
  });

  return {
    ok: true,
    message: `Cleared video files for ${cleared} capture(s) in this session.`,
  };
}
