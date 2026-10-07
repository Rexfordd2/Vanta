import type { Json } from "@/lib/supabase/database.types";
import type {
  ArenaInviteRecord,
  ArenaMatchPlayerRecord,
  ArenaMatchRecord,
  ArenaMatchResultRecord,
  InsertDto,
  SupabaseTypedClient,
  UpdateDto,
} from "@/lib/supabase/types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "@/lib/supabase/repositories/shared";
import type {
  ArenaInviteStatus,
  ArenaMatchStatus,
  ArenaMatchType,
  ArenaMatchVisibility,
  ArenaMeasurementClass,
} from "@/lib/arena/types";
import { ARENA_RULES_VERSION, ARENA_SCORING_VERSION } from "@/lib/arena/types";
import { isAllowedArenaMatchTransition } from "@/lib/arena/lifecycle";
import {
  generateInvitationToken,
  hashInvitationToken,
} from "@/lib/auth/invitation-token";
import { generateArenaShortCode, hashArenaSecret } from "@/lib/arena/invite-secrets";

export type {
  ArenaInviteRecord,
  ArenaMatchPlayerRecord,
  ArenaMatchRecord,
  ArenaMatchResultRecord,
};

export type ArenaInviteSecrets = {
  rawToken: string;
  tokenHash: string;
  shortCode: string;
  shortCodeHash: string;
};

export type ArenaInvitePreview = {
  inviteId: string;
  matchId: string;
  gameSlug: string;
  matchType: ArenaMatchType;
  matchStatus: ArenaMatchStatus;
  rulesVersion: string;
  scoringVersion: string;
  challengerLabel: string;
  scoreToBeat: number | null;
  measurementClass: ArenaMeasurementClass | null;
  expiresAt: string;
  inviteStatus: ArenaInviteStatus;
  rulesSnapshot: Record<string, unknown> | null;
};

export async function createArenaMatch(
  client: SupabaseTypedClient,
  input: {
    createdBy: string;
    gameSlug: string;
    matchType: ArenaMatchType;
    visibility?: ArenaMatchVisibility;
    rulesVersion?: string;
    scoringVersion?: string;
    eventId?: string | null;
    roomId?: string | null;
    rulesSnapshot?: Record<string, unknown> | null;
  }
): Promise<ArenaMatchRecord> {
  const row: InsertDto<"arena_matches"> = {
    created_by: input.createdBy,
    game_slug: input.gameSlug,
    match_type: input.matchType,
    visibility: input.visibility ?? "private",
    rules_version: input.rulesVersion ?? ARENA_RULES_VERSION,
    scoring_version: input.scoringVersion ?? ARENA_SCORING_VERSION,
    event_id: input.eventId ?? null,
    room_id: input.roomId ?? null,
    rules_snapshot: (input.rulesSnapshot ?? {}) as Json,
  };
  const { data, error } = await client
    .from("arena_matches")
    .insert(row)
    .select("*")
    .single();
  return assertSupabaseSingleResult(data, error, "Unable to create arena match");
}

export async function addSelfToArenaMatch(
  client: SupabaseTypedClient,
  input: { matchId: string; athleteId: string; seedOrder?: number | null }
): Promise<ArenaMatchPlayerRecord> {
  const { data, error } = await client
    .from("arena_match_players")
    .insert({
      match_id: input.matchId,
      athlete_id: input.athleteId,
      join_status: "joined",
      seed_order: input.seedOrder ?? 1,
    })
    .select("*")
    .single();
  return assertSupabaseSingleResult(data, error, "Unable to join arena match");
}

export async function getArenaMatch(
  client: SupabaseTypedClient,
  matchId: string
): Promise<ArenaMatchRecord | null> {
  const { data, error } = await client
    .from("arena_matches")
    .select("*")
    .eq("id", matchId)
    .maybeSingle();
  if (error) {
    throw new Error(`Unable to load arena match: ${error.message}`);
  }
  return data;
}

export async function listArenaMatchPlayers(
  client: SupabaseTypedClient,
  matchId: string
): Promise<ArenaMatchPlayerRecord[]> {
  const { data, error } = await client
    .from("arena_match_players")
    .select("*")
    .eq("match_id", matchId)
    .order("seed_order", { ascending: true });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena players");
}

export async function listArenaMatchResults(
  client: SupabaseTypedClient,
  matchId: string
): Promise<ArenaMatchResultRecord[]> {
  const { data, error } = await client
    .from("arena_match_results")
    .select("*")
    .eq("match_id", matchId)
    .order("completed_at", { ascending: true });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena results");
}

export async function transitionArenaMatch(
  client: SupabaseTypedClient,
  input: { matchId: string; from: ArenaMatchStatus; to: ArenaMatchStatus }
): Promise<ArenaMatchRecord> {
  if (!isAllowedArenaMatchTransition(input.from, input.to)) {
    throw new Error(`illegal arena match transition: ${input.from} -> ${input.to}`);
  }
  const patch: UpdateDto<"arena_matches"> = { status: input.to };
  if (input.to === "active") patch.starts_at = new Date().toISOString();
  if (input.to === "complete") patch.completed_at = new Date().toISOString();
  const { data, error } = await client
    .from("arena_matches")
    .update(patch)
    .eq("id", input.matchId)
    .eq("status", input.from)
    .select("*")
    .single();
  return assertSupabaseSingleResult(data, error, "Unable to transition arena match");
}

export function issueArenaInviteSecrets(): ArenaInviteSecrets {
  const rawToken = generateInvitationToken();
  const shortCode = generateArenaShortCode();
  return {
    rawToken,
    tokenHash: hashInvitationToken(rawToken),
    shortCode,
    shortCodeHash: hashArenaSecret(shortCode),
  };
}

export async function insertArenaInvite(
  client: SupabaseTypedClient,
  input: {
    matchId: string;
    createdBy: string;
    secrets: ArenaInviteSecrets;
    expiresAt: string;
  }
): Promise<ArenaInviteRecord> {
  const { data, error } = await client
    .from("arena_invites")
    .insert({
      match_id: input.matchId,
      created_by: input.createdBy,
      token_hash: input.secrets.tokenHash,
      short_code_hash: input.secrets.shortCodeHash,
      expires_at: input.expiresAt,
    })
    .select("*")
    .single();
  return assertSupabaseSingleResult(data, error, "Unable to create arena invite");
}

export async function previewArenaInvite(
  client: SupabaseTypedClient,
  secretHash: string
): Promise<ArenaInvitePreview | null> {
  const { data, error } = await client.rpc("arena_preview_invite", {
    p_secret_hash: secretHash,
  });
  if (error) {
    throw new Error(`Unable to preview arena invite: ${error.message}`);
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    inviteId: row.invite_id,
    matchId: row.match_id,
    gameSlug: row.game_slug,
    matchType: row.match_type,
    matchStatus: row.match_status,
    rulesVersion: row.rules_version,
    scoringVersion: row.scoring_version,
    challengerLabel: row.challenger_label,
    scoreToBeat: row.score_to_beat,
    measurementClass: row.measurement_class,
    expiresAt: row.expires_at,
    inviteStatus: row.invite_status,
    rulesSnapshot:
      row.rules_snapshot &&
      typeof row.rules_snapshot === "object" &&
      !Array.isArray(row.rules_snapshot)
        ? (row.rules_snapshot as Record<string, unknown>)
        : null,
  };
}

export async function redeemArenaInvite(
  client: SupabaseTypedClient,
  secretHash: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_redeem_invite", {
    p_secret_hash: secretHash,
  });
  if (error) {
    throw new Error(`Unable to redeem arena invite: ${error.message}`);
  }
  return typeof data === "string" ? data : "invalid";
}

export async function finalizeArenaMatchResult(
  client: SupabaseTypedClient,
  input: { matchId: string; challengeAttemptId: string }
): Promise<ArenaMatchResultRecord> {
  if (!input.challengeAttemptId) {
    throw new Error("Invalid arena result: attempt_required");
  }
  const { data, error } = await client.rpc("arena_finalize_match_result", {
    p_match_id: input.matchId,
    p_challenge_attempt_id: input.challengeAttemptId,
  });
  if (error) {
    throw new Error(`Unable to finalize arena result: ${error.message}`);
  }
  return assertSupabaseSingleResult(data, error, "Unable to finalize arena result");
}

export async function recomputeArenaMatchRanks(
  client: SupabaseTypedClient,
  matchId: string
): Promise<void> {
  const { error } = await client.rpc("arena_recompute_match_ranks", {
    p_match_id: matchId,
  });
  if (error) {
    throw new Error(`Unable to recompute arena ranks: ${error.message}`);
  }
}

export async function listArenaMatchesForAthlete(
  client: SupabaseTypedClient,
  input: { athleteId: string; limit?: number }
): Promise<ArenaMatchRecord[]> {
  const { data: playerRows, error: playerError } = await client
    .from("arena_match_players")
    .select("match_id")
    .eq("athlete_id", input.athleteId)
    .order("created_at", { ascending: false })
    .limit(input.limit ?? 12);
  if (playerError) {
    throw new Error(`Unable to list arena matches: ${playerError.message}`);
  }
  const matchIds = [...new Set((playerRows ?? []).map((row) => row.match_id))];
  if (matchIds.length === 0) return [];
  const { data, error } = await client
    .from("arena_matches")
    .select("*")
    .in("id", matchIds)
    .eq("match_type", "async_duel")
    .order("created_at", { ascending: false });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena matches");
}

export async function listArenaCompetitionMatchesForAthlete(
  client: SupabaseTypedClient,
  input: { athleteId: string; limit?: number }
): Promise<ArenaMatchRecord[]> {
  const { data: playerRows, error: playerError } = await client
    .from("arena_match_players")
    .select("match_id")
    .eq("athlete_id", input.athleteId)
    .order("created_at", { ascending: false })
    .limit(input.limit ?? 40);
  if (playerError) {
    throw new Error(`Unable to list arena matches: ${playerError.message}`);
  }
  const matchIds = [...new Set((playerRows ?? []).map((row) => row.match_id))];
  if (matchIds.length === 0) return [];
  const { data, error } = await client
    .from("arena_matches")
    .select("*")
    .in("id", matchIds)
    .order("created_at", { ascending: false });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena matches");
}

export async function listArenaMatchPlayersByMatchIds(
  client: SupabaseTypedClient,
  matchIds: readonly string[]
): Promise<ArenaMatchPlayerRecord[]> {
  if (matchIds.length === 0) return [];
  const { data, error } = await client
    .from("arena_match_players")
    .select("*")
    .in("match_id", [...matchIds])
    .order("seed_order", { ascending: true });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena players");
}

export async function listArenaMatchResultsByMatchIds(
  client: SupabaseTypedClient,
  matchIds: readonly string[]
): Promise<ArenaMatchResultRecord[]> {
  if (matchIds.length === 0) return [];
  const { data, error } = await client
    .from("arena_match_results")
    .select("*")
    .in("match_id", [...matchIds])
    .order("completed_at", { ascending: true });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena results");
}

export async function createSoloArenaMatch(
  client: SupabaseTypedClient,
  input: { athleteId: string; gameSlug: string }
): Promise<{ match: ArenaMatchRecord; player: ArenaMatchPlayerRecord }> {
  const match = await createArenaMatch(client, {
    createdBy: input.athleteId,
    gameSlug: input.gameSlug,
    matchType: "solo",
    visibility: "private",
  });
  const player = await addSelfToArenaMatch(client, {
    matchId: match.id,
    athleteId: input.athleteId,
    seedOrder: 1,
  });
  const opened = await transitionArenaMatch(client, {
    matchId: match.id,
    from: "draft",
    to: "active",
  });
  return { match: opened, player };
}
