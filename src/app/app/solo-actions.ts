"use server";

import { FLAGS } from "@/config/feature-flags";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSessionRole } from "@/lib/auth/session-role";

export interface SoloStatus {
  /** True when Solo mode applies to this athlete: switch on and no team. */
  solo: boolean;
  /**
   * True for an athlete on a team while the switch is on. They keep the team
   * Today screen and get a "Train on my own" card beside it.
   */
  teamAthlete?: boolean;
}

/**
 * Solo mode applies to a signed-in athlete with no active team membership,
 * since a coach is only ever linked through a team. Read only. Any error, a
 * non-athlete role, demo mode or the switch being off all return solo: false,
 * so the existing coach flow is the fallback. An athlete on a team gets
 * teamAthlete: true so Today can offer training on their own as well.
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
    const onTeam = (data ?? []).length > 0;
    return { solo: !onTeam, teamAthlete: onTeam };
  } catch {
    return { solo: false };
  }
}
