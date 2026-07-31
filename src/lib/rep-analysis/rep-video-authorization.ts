/**
 * Authorized signed playback for private rep videos.
 *
 * Signed URLs are minted only after ownership / roster checks succeed.
 * Never log the signed URL. TTL is bounded.
 */

import type { SupabaseTypedClient } from "@/lib/supabase/types";
import { createRepVideoSignedUrl } from "@/lib/supabase/storage";

export const REP_VIDEO_SIGNED_URL_TTL_SECONDS = 60 * 15;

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
        | "storage_error";
    };

/**
 * Athlete owner: may mint a signed URL for their own capture.
 */
export async function authorizeAthleteRepVideoPlayback(
  client: SupabaseTypedClient,
  athleteId: string,
  repCaptureId: string
): Promise<RepVideoAuthDecision> {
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
