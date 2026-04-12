import type {
  AchievementRecord,
  InsertDto,
  MissionRecord,
  SupabaseTypedClient,
} from "../types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "./shared";

export async function createMission(
  client: SupabaseTypedClient,
  input: InsertDto<"missions">
): Promise<MissionRecord> {
  const { data, error } = await client
    .from("missions")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to create mission");
}

export async function updateMission(
  client: SupabaseTypedClient,
  missionId: string,
  updates: Partial<InsertDto<"missions">>
): Promise<MissionRecord> {
  const { data, error } = await client
    .from("missions")
    .update(updates)
    .eq("id", missionId)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to update mission");
}

export async function listAthleteMissions(
  client: SupabaseTypedClient,
  athleteId: string
): Promise<MissionRecord[]> {
  const { data, error } = await client
    .from("missions")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false });

  return assertSupabaseResult(data ?? [], error, "Unable to list missions");
}

export async function createAchievement(
  client: SupabaseTypedClient,
  input: InsertDto<"achievements">
): Promise<AchievementRecord> {
  const { data, error } = await client
    .from("achievements")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to create achievement");
}

export async function listAthleteAchievements(
  client: SupabaseTypedClient,
  athleteId: string
): Promise<AchievementRecord[]> {
  const { data, error } = await client
    .from("achievements")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("earned_at", { ascending: false });

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to list athlete achievements"
  );
}
