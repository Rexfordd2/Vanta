import type {
  ChallengeAttemptRecord,
  InsertDto,
  SupabaseTypedClient,
} from "../types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "./shared";

function isMissingChallengeAttemptsTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  const message =
    "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
  return code === "42P01" || message.toLowerCase().includes("challenge_attempts");
}

export async function createChallengeAttempt(
  client: SupabaseTypedClient,
  input: InsertDto<"challenge_attempts">
): Promise<ChallengeAttemptRecord> {
  const { data, error } = await client
    .from("challenge_attempts")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(
    data,
    error,
    "Unable to create challenge attempt"
  );
}

export async function listChallengeAttemptsForAthlete(
  client: SupabaseTypedClient,
  athleteId: string,
  limit = 100
): Promise<ChallengeAttemptRecord[]> {
  const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 500) : 100;
  const { data, error } = await client
    .from("challenge_attempts")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to list challenge attempts"
  );
}

export async function listChallengeAttemptsForAthletes(
  client: SupabaseTypedClient,
  athleteIds: string[],
  limit = 500
): Promise<ChallengeAttemptRecord[]> {
  if (athleteIds.length === 0) {
    return [];
  }
  const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 2000) : 500;
  const { data, error } = await client
    .from("challenge_attempts")
    .select("*")
    .in("athlete_id", athleteIds)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error && isMissingChallengeAttemptsTable(error)) {
    // Migration may not be applied yet in some environments; fail open.
    return [];
  }

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to list challenge attempts"
  );
}

