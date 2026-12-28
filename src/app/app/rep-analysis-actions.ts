"use server";

import { adultBetaAccess, ageBandFromSettings } from "@/lib/arena/adult-beta-access";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";

export interface RepAnalysisAccess {
  allowed: boolean;
  /** The athlete's saved height, to prefill the scale. Read only. */
  heightCm: number | null;
}

/**
 * Whether the signed-in athlete may open Rep Analysis (adults only, the same
 * check as the other camera betas), plus their saved height. Reads one row;
 * writes nothing.
 */
export async function getRepAnalysisAccessAction(): Promise<RepAnalysisAccess> {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return { allowed: false, heightCm: null };
  try {
    const { data } = await supabase
      .from("athlete_profiles")
      .select("settings, height_cm")
      .eq("id", user.id)
      .maybeSingle();
    const access = adultBetaAccess(ageBandFromSettings(data?.settings));
    const height = typeof data?.height_cm === "number" && data.height_cm > 0 ? data.height_cm : null;
    return { allowed: access.allowed, heightCm: access.allowed ? height : null };
  } catch {
    return { allowed: false, heightCm: null };
  }
}
