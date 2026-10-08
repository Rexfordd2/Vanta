import type {
  ArenaAchievementRecord,
  ArenaCrewMemberRecord,
  ArenaCrewRecord,
  ArenaSeasonRecord,
  SupabaseTypedClient,
} from "@/lib/supabase/types";
import { assertSupabaseResult } from "@/lib/supabase/repositories/shared";
import { generateArenaShortCode, hashArenaSecret } from "@/lib/arena/invite-secrets";
import {
  isArenaCrewJoinStatus,
  isArenaCrewStatus,
  type ArenaCrewJoinStatus,
  type ArenaCrewStatus,
} from "@/lib/arena/crew-ui";
import {
  isArenaSeasonStatus,
  type ArenaSeasonCompetitionRow,
  type ArenaSeasonStatus,
} from "@/lib/arena/season-ui";
import type { ArenaMatchType, ArenaMeasurementClass } from "@/lib/arena/types";

export type { ArenaCrewMemberRecord, ArenaCrewRecord, ArenaSeasonRecord };

export type ArenaCrewSecrets = {
  shortCode: string;
  codeHash: string;
};

export type ArenaCrewPreview = {
  crewId: string;
  name: string;
  status: ArenaCrewStatus;
  capacity: number;
  memberCount: number;
  hostLabel: string;
};

export function issueArenaCrewSecrets(): ArenaCrewSecrets {
  const shortCode = generateArenaShortCode();
  return { shortCode, codeHash: hashArenaSecret(shortCode) };
}

export async function createArenaCrew(
  client: SupabaseTypedClient,
  input: { codeHash: string; name: string }
): Promise<string> {
  const { data, error } = await client.rpc("arena_create_crew", {
    p_code_hash: input.codeHash,
    p_name: input.name,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to create crew: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function previewArenaCrew(
  client: SupabaseTypedClient,
  codeHash: string
): Promise<ArenaCrewPreview | null> {
  const { data, error } = await client.rpc("arena_preview_crew", {
    p_code_hash: codeHash,
  });
  if (error) throw new Error(`Unable to preview crew: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const item = row as Record<string, unknown>;
  if (typeof item.crew_id !== "string") return null;
  if (typeof item.status !== "string" || !isArenaCrewStatus(item.status)) return null;
  return {
    crewId: item.crew_id,
    name: typeof item.name === "string" ? item.name : "Crew",
    status: item.status,
    capacity: typeof item.capacity === "number" ? item.capacity : 8,
    memberCount: typeof item.member_count === "number" ? item.member_count : 0,
    hostLabel: typeof item.host_label === "string" ? item.host_label : "Athlete",
  };
}

export async function joinArenaCrew(
  client: SupabaseTypedClient,
  codeHash: string
): Promise<{ result: ArenaCrewJoinStatus; crewId: string | null }> {
  const { data, error } = await client.rpc("arena_join_crew", {
    p_code_hash: codeHash,
  });
  if (error) throw new Error(`Unable to join crew: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  const result = row && typeof row === "object" ? (row as { result?: string }).result : null;
  const crewId =
    row && typeof row === "object" ? (row as { crew_id?: string | null }).crew_id : null;
  if (!result || !isArenaCrewJoinStatus(result)) {
    return { result: "invalid", crewId: crewId ?? null };
  }
  return { result, crewId: crewId ?? null };
}

export async function getArenaCrew(
  client: SupabaseTypedClient,
  crewId: string
): Promise<ArenaCrewRecord | null> {
  const { data, error } = await client
    .from("arena_crews")
    .select("*")
    .eq("id", crewId)
    .maybeSingle();
  if (error) throw new Error(`Unable to load crew: ${error.message}`);
  return data;
}

export async function listArenaCrewMembers(
  client: SupabaseTypedClient,
  crewId: string
): Promise<ArenaCrewMemberRecord[]> {
  const { data, error } = await client
    .from("arena_crew_members")
    .select("*")
    .eq("crew_id", crewId)
    .eq("member_status", "joined")
    .order("seed_order", { ascending: true });
  return assertSupabaseResult(data ?? [], error, "Unable to list crew members");
}

export async function listArenaCrewsForAthlete(
  client: SupabaseTypedClient,
  input: { athleteId: string }
): Promise<ArenaCrewRecord[]> {
  const { data: memberRows, error: memberError } = await client
    .from("arena_crew_members")
    .select("crew_id")
    .eq("athlete_id", input.athleteId)
    .eq("member_status", "joined");
  if (memberError) throw new Error(`Unable to list crews: ${memberError.message}`);
  const ids = [...new Set((memberRows ?? []).map((row) => row.crew_id))];
  if (ids.length === 0) return [];
  const { data, error } = await client.from("arena_crews").select("*").in("id", ids);
  return assertSupabaseResult(data ?? [], error, "Unable to list crews");
}

export async function leaveArenaCrew(
  client: SupabaseTypedClient,
  crewId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_leave_crew", { p_crew_id: crewId });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to leave crew: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function disbandArenaCrew(
  client: SupabaseTypedClient,
  crewId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_disband_crew", { p_crew_id: crewId });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to disband crew: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function rotateArenaCrewCode(
  client: SupabaseTypedClient,
  input: { crewId: string; codeHash: string }
): Promise<void> {
  const { error } = await client.rpc("arena_rotate_crew_code", {
    p_crew_id: input.crewId,
    p_code_hash: input.codeHash,
  });
  if (error) throw new Error(`Unable to rotate crew code: ${error.message}`);
}

export async function ensureActiveArenaSeason(
  client: SupabaseTypedClient
): Promise<string> {
  const { data, error } = await client.rpc("arena_ensure_active_season");
  if (error || typeof data !== "string") {
    throw new Error(`Unable to load season: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function getArenaSeason(
  client: SupabaseTypedClient,
  seasonId: string
): Promise<ArenaSeasonRecord | null> {
  const { data, error } = await client
    .from("arena_seasons")
    .select("*")
    .eq("id", seasonId)
    .maybeSingle();
  if (error) throw new Error(`Unable to load season: ${error.message}`);
  return data;
}

export async function listArenaSeasonCompetitionRows(
  client: SupabaseTypedClient,
  seasonId: string
): Promise<ArenaSeasonCompetitionRow[]> {
  const { data, error } = await client.rpc("arena_season_competition_rows", {
    p_season_id: seasonId,
  });
  if (error) throw new Error(`Unable to load season results: ${error.message}`);
  return (data ?? []).flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as Record<string, unknown>;
    if (typeof item.competitor_key !== "string" || typeof item.match_key !== "string") return [];
    if (typeof item.match_type !== "string") return [];
    return [
      {
        competitorKey: item.competitor_key,
        isYou: item.is_you === true,
        label: typeof item.label === "string" ? item.label : "Athlete",
        crewId: typeof item.crew_id === "string" ? item.crew_id : null,
        crewName: typeof item.crew_name === "string" ? item.crew_name : null,
        matchKey: item.match_key,
        matchType: item.match_type as ArenaMatchType,
        gameSlug: typeof item.game_slug === "string" ? item.game_slug : "just-lift",
        eventKey: typeof item.event_key === "string" ? item.event_key : null,
        score: typeof item.score === "number" ? item.score : null,
        comparableKey: typeof item.comparable_key === "string" ? item.comparable_key : "",
        measurementClass: (typeof item.measurement_class === "string"
          ? item.measurement_class
          : "unavailable") as ArenaMeasurementClass,
        completedAt: typeof item.completed_at === "string" ? item.completed_at : "",
        leaderboardEligible: item.leaderboard_eligible === true,
        disqualified: item.disqualified === true,
      } satisfies ArenaSeasonCompetitionRow,
    ];
  });
}

/** Service-role client only. The server evaluates achievements before granting. */
export async function grantArenaAchievement(
  client: SupabaseTypedClient,
  input: { athleteId: string; type: string; title: string; seasonId: string | null }
): Promise<string | null> {
  const { data, error } = await client.rpc("arena_grant_achievement_for", {
    p_athlete_id: input.athleteId,
    p_achievement_type: input.type,
    p_title: input.title,
    p_season_id: input.seasonId,
  });
  if (error) throw new Error(`Unable to grant achievement: ${error.message}`);
  return typeof data === "string" ? data : null;
}

export async function listArenaAchievementsForAthlete(
  client: SupabaseTypedClient,
  athleteId: string
): Promise<ArenaAchievementRecord[]> {
  const { data, error } = await client
    .from("arena_achievements")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false });
  return assertSupabaseResult(data ?? [], error, "Unable to list achievements");
}

export function isLoadedSeasonStatus(value: string): value is ArenaSeasonStatus {
  return isArenaSeasonStatus(value);
}
