"use server";

import { FLAGS } from "@/config/feature-flags";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSessionRole } from "@/lib/auth/session-role";

export interface SoloStatus {
  /** True when Solo mode applies to this athlete: switch on and no team. */
  solo: boolean;
}

/**
 * Solo mode applies to a signed-in athlete with no active team membership,
 * since a coach is only ever linked through a team. Read only. Any error, a
 * non-athlete role, demo mode or the switch being off all return solo: false,
 * so the existing coach flow is the fallback.
 */
export async function getSoloStatusAction(): Promise<SoloStatus> {
  if (!FLAGS.soloMode || FLAGS.demoMode) return { solo: false };
  try {
    const supabase = await createSupabaseServerComponentClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return { solo: false };
    if (getSessionRole(user) !== "athlete") return { solo: false };
    const { data, error: teamError } = await supabase
      .from("team_athletes")
      .select("id")
      .eq("athlete_id", user.id)
      .eq("is_active", true)
      .limit(1);
    if (teamError) return { solo: false };
    return { solo: (data ?? []).length === 0 };
  } catch {
    return { solo: false };
  }
}
