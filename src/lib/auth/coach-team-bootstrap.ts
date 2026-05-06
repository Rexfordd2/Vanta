import type { Database } from "@/lib/supabase/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_TEAM_NAME_LEN = 200;

/**
 * Ensures the coach has at least one active `team_coaches` row with a backing
 * `teams` row. Idempotent — no-op when the coach already has an active assignment.
 *
 * Uses the service-role client so it works regardless of RLS bootstrap timing.
 */
export async function ensureDefaultCoachTeam(
  admin: SupabaseClient<Database>,
  coachId: string,
  teamName: string
): Promise<void> {
  const { data: existing } = await admin
    .from("team_coaches")
    .select("id")
    .eq("coach_id", coachId)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return;
  }

  const name = teamName.trim().slice(0, MAX_TEAM_NAME_LEN) || "My team";
  const slug = `coach-${coachId}`;

  const { data: team, error: teamError } = await admin
    .from("teams")
    .upsert(
      {
        slug,
        name,
        sport: "General",
        owner_coach_id: coachId,
        settings: { source: "default_team_bootstrap" },
      },
      { onConflict: "slug" }
    )
    .select("id")
    .single();

  if (teamError || !team?.id) {
    console.error(
      "[coach-team-bootstrap] teams upsert failed:",
      teamError?.message ?? "no row"
    );
    throw new Error(teamError?.message ?? "Unable to create default team.");
  }

  const { error: tcError } = await admin.from("team_coaches").upsert(
    {
      team_id: team.id,
      coach_id: coachId,
      role: "head",
      is_active: true,
      metadata: { source: "default_team_bootstrap" },
    },
    { onConflict: "team_id,coach_id" }
  );

  if (tcError) {
    console.error("[coach-team-bootstrap] team_coaches upsert failed:", tcError.message);
    throw new Error(tcError.message);
  }
}
