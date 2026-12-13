/**
 * Authorized signed playback for private rep videos.
 *
 * Signed URLs are minted only after ownership / roster checks succeed.
 * Never log the signed URL. TTL is bounded.
 */

import type { SupabaseTypedClient } from "@/lib/supabase/types";
import { buildRepPoseSidecarPath, createRepVideoSignedUrl } from "@/lib/supabase/storage";
import { getRepVideosBucket } from "@/lib/supabase/env";
import { parseStoredPoseSamples } from "@/lib/capture/pose-sidecar-contract";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

export const REP_VIDEO_SIGNED_URL_TTL_SECONDS = 60 * 15;

/** Cache-Control for any HTTP wrapper around playback minting. */
export const REP_VIDEO_PLAYBACK_CACHE_CONTROL =
  "private, no-store, max-age=0, must-revalidate";

export type RepVideoAuthDecision =
  | {
      allowed: true;
      videoPath: string;
      expiresInSeconds: number;
    }
  | {
      allowed: false;
      reason:
        | "unauthenticated"
        | "not_found"
        | "forbidden"
        | "missing_video"
        | "storage_error"
        | "rate_limited";
    };

export type PlaybackDiagnosticEvent =
  | "playback_request_succeeded"
  | "playback_request_denied"
  | "playback_asset_missing"
  | "playback_url_refreshed"
  | "playback_failed";

/**
 * Reject empty, path-like, or oversized capture ids before any storage lookup.
 * Real rows use UUIDs; unit tests may use opaque hyphenated tokens.
 */
export function isPlausibleRepCaptureId(repCaptureId: string): boolean {
  if (typeof repCaptureId !== "string") return false;
  const id = repCaptureId.trim();
  if (id.length < 4 || id.length > 64) return false;
  if (id.includes("/") || id.includes("\\") || id.includes("..") || id.includes("?")) {
    return false;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return true;
  }
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id);
}

/**
 * Structured non-PII diagnostic. Never include signed URLs, emails, or raw
 * user identifiers. Optional opaque eventRef may be a non-reversible hash.
 */
export function logPlaybackDiagnostic(
  event: PlaybackDiagnosticEvent,
  detail: { reason?: string; role?: "athlete" | "coach"; refreshed?: boolean } = {}
): void {
  console.info(`[playback] ${event}`, {
    reason: detail.reason ?? null,
    role: detail.role ?? null,
    refreshed: detail.refreshed === true,
  });
}

/**
 * Athlete owner: may mint a signed URL for their own capture.
 */
export async function authorizeAthleteRepVideoPlayback(
  client: SupabaseTypedClient,
  athleteId: string,
  repCaptureId: string
): Promise<RepVideoAuthDecision> {
  if (!athleteId) {
    return { allowed: false, reason: "unauthenticated" };
  }

  if (!isPlausibleRepCaptureId(repCaptureId)) {
    return { allowed: false, reason: "not_found" };
  }

  const { data: capture } = await client
    .from("rep_captures")
    .select("video_path, athlete_id")
    .eq("id", repCaptureId)
    .eq("athlete_id", athleteId)
    .maybeSingle();

  if (!capture) {
    return { allowed: false, reason: "not_found" };
  }

  if (!capture.video_path) {
    return { allowed: false, reason: "missing_video" };
  }

  return {
    allowed: true,
    videoPath: capture.video_path,
    expiresInSeconds: REP_VIDEO_SIGNED_URL_TTL_SECONDS,
  };
}

/**
 * Linked coach: active team_coaches ⋈ active team_athletes for the capture athlete.
 */
export async function authorizeCoachRepVideoPlayback(
  client: SupabaseTypedClient,
  coachId: string,
  repCaptureId: string
): Promise<RepVideoAuthDecision> {
  if (!coachId) {
    return { allowed: false, reason: "unauthenticated" };
  }

  if (!isPlausibleRepCaptureId(repCaptureId)) {
    return { allowed: false, reason: "not_found" };
  }

  const { data: capture } = await client
    .from("rep_captures")
    .select("video_path, athlete_id")
    .eq("id", repCaptureId)
    .maybeSingle();

  if (!capture) {
    return { allowed: false, reason: "not_found" };
  }

  if (!capture.video_path) {
    return { allowed: false, reason: "missing_video" };
  }

  const { data: coachTeams } = await client
    .from("team_coaches")
    .select("team_id")
    .eq("coach_id", coachId)
    .eq("is_active", true);

  const teamIds = (coachTeams ?? []).map((t) => t.team_id);
  if (teamIds.length === 0) {
    return { allowed: false, reason: "forbidden" };
  }

  const { data: membership } = await client
    .from("team_athletes")
    .select("id")
    .eq("athlete_id", capture.athlete_id)
    .in("team_id", teamIds)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return { allowed: false, reason: "forbidden" };
  }

  return {
    allowed: true,
    videoPath: capture.video_path,
    expiresInSeconds: REP_VIDEO_SIGNED_URL_TTL_SECONDS,
  };
}

export async function mintAuthorizedRepVideoSignedUrl(
  client: SupabaseTypedClient,
  decision: Extract<RepVideoAuthDecision, { allowed: true }>
): Promise<{ signedUrl: string; expiresInSeconds: number } | null> {
  try {
    const signedUrl = await createRepVideoSignedUrl(
      client,
      decision.videoPath,
      decision.expiresInSeconds
    );
    return {
      signedUrl,
      expiresInSeconds: decision.expiresInSeconds,
    };
  } catch {
    return null;
  }
}

/**
 * Pose samples saved beside an authorized rep video, for replay overlays. Call only
 * with an allowed decision from the athlete or coach checks above. Never log the
 * payload. Returns null when there's no sidecar or it fails the strict read.
 */
export async function loadAuthorizedPoseSamples(
  client: SupabaseTypedClient,
  decision: Extract<RepVideoAuthDecision, { allowed: true }>
): Promise<LandmarkFrame[] | null> {
  try {
    const { data, error } = await client.storage
      .from(getRepVideosBucket())
      .download(buildRepPoseSidecarPath(decision.videoPath));
    if (error || !data) return null;
    return parseStoredPoseSamples(await data.text());
  } catch {
    return null;
  }
}
