"use server";

/**
 * Saves the signed-in athlete's age group in athlete_profiles.settings, once.
 * The adults-only betas (Movement Lab and the other camera betas) read it.
 * Same rules as the Athlete Houze age-group step: an age group already on file
 * is never changed, and 13 to 17 needs a parent or guardian's email and consent.
 */

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { checkRateLimit, RATE_LIMITS } from "@/lib/server/rate-limit";
import { applyAgeGroupStep } from "@/lib/athlete-houze-eligibility";
import type { AgeBand } from "@/lib/trust/age-band";

export type SaveAgeGroupResult =
  | { ok: true; ageBand: AgeBand }
  | { ok: false; error: string };

export async function saveAgeGroupAction(formData: FormData): Promise<SaveAgeGroupResult> {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return { ok: false, error: "Session expired. Please sign in again." };

  const limit = checkRateLimit(user.id, RATE_LIMITS.athleteHouzeLink);
  if (!limit.allowed) {
    return { ok: false, error: `Too many tries. Try again in ${limit.retryAfterSec}s.` };
  }

  const { data: profile } = await supabase
    .from("athlete_profiles")
    .select("settings")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile) {
    return { ok: false, error: "Save your profile in Settings first, then add your age group." };
  }

  const step = applyAgeGroupStep(profile.settings, {
    ageBand: String(formData.get("ageBand") ?? "") as AgeBand,
    guardianEmail: String(formData.get("guardianEmail") ?? ""),
    guardianAttestation:
      formData.get("guardianAttestation") === "on" ||
      formData.get("guardianAttestation") === "true",
  });
  if (!step.ok) return { ok: false, error: step.error };

  const { data: updated, error: writeError } = await supabase
    .from("athlete_profiles")
    .update({ settings: step.settings })
    .eq("id", user.id)
    .select("id");
  if (writeError || !updated || updated.length === 0) {
    if (writeError) console.error("[age-group] write failed:", writeError.message);
    return { ok: false, error: "Your age group couldn't be saved. Try again." };
  }
  return { ok: true, ageBand: step.ageBand };
}
