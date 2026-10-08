import type { SupabaseTypedClient } from "@/lib/supabase/types";

export type CaptureBindingInput = {
  attemptId: string;
  athleteId: string;
  attemptCreatedAt: string;
  repCaptureId: string;
};

export type CaptureBindingFacts = {
  captureOwnerId: string | null;
  captureCreatedAt: string | null;
  analysisProvenance: string | null;
  claimedByOtherAttempt: boolean;
};

/**
 * Mirrors the database rule for `server_analysis`: the capture belongs to the
 * athlete, was recorded after the attempt started, was scored on the server
 * from pose evidence, and is not already the evidence for another attempt.
 * Anything else is practice and never enters Arena standings.
 */
export function captureBindingAuthority(
  input: Pick<CaptureBindingInput, "athleteId" | "attemptCreatedAt">,
  facts: CaptureBindingFacts
): "server_analysis" | "practice" {
  if (facts.captureOwnerId !== input.athleteId) return "practice";
  if (!facts.captureCreatedAt) return "practice";
  if (new Date(facts.captureCreatedAt).getTime() < new Date(input.attemptCreatedAt).getTime()) {
    return "practice";
  }
  if (facts.analysisProvenance !== "server_pose") return "practice";
  if (facts.claimedByOtherAttempt) return "practice";
  return "server_analysis";
}

export async function resolveCaptureBindingAuthority(
  client: SupabaseTypedClient,
  input: CaptureBindingInput
): Promise<"server_analysis" | "practice"> {
  const [{ data: capture }, { data: analysis }, { data: claimed }] = await Promise.all([
    client
      .from("rep_captures")
      .select("athlete_id, created_at")
      .eq("id", input.repCaptureId)
      .eq("athlete_id", input.athleteId)
      .maybeSingle(),
    client
      .from("rep_analyses")
      .select("score_provenance")
      .eq("rep_capture_id", input.repCaptureId)
      .eq("athlete_id", input.athleteId)
      .maybeSingle(),
    client
      .from("challenge_attempts")
      .select("id")
      .eq("athlete_id", input.athleteId)
      .eq("rep_capture_id", input.repCaptureId)
      .eq("score_authority", "server_analysis")
      .eq("score_status", "finalized")
      .neq("id", input.attemptId)
      .limit(1),
  ]);
  return captureBindingAuthority(input, {
    captureOwnerId: capture?.athlete_id ?? null,
    captureCreatedAt: capture?.created_at ?? null,
    analysisProvenance: analysis?.score_provenance ?? null,
    claimedByOtherAttempt: Array.isArray(claimed) && claimed.length > 0,
  });
}
