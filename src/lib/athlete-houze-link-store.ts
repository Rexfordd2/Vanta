import type { SupabaseTypedClient } from "@/lib/supabase/types";

/**
 * True only while the athlete's Athlete Houze link row reads "linked".
 * Any read error counts as not linked, so nothing is sent by mistake.
 */
export async function isAthleteHouzeLinked(
  client: SupabaseTypedClient,
  athleteId: string,
): Promise<boolean> {
  const { data, error } = await client
    .from("athlete_houze_links")
    .select("status")
    .eq("athlete_id", athleteId)
    .maybeSingle();
  if (error || !data) return false;
  return data.status === "linked";
}

export function athleteHouzeLinkLookup(client: SupabaseTypedClient) {
  return (athleteId: string) => isAthleteHouzeLinked(client, athleteId);
}
