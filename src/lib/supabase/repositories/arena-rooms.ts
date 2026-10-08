import type { ArenaRoomTurnOutcomeReason, Json } from "@/lib/supabase/database.types";
import type {
  ArenaRoomMemberRecord,
  ArenaRoomRecord,
  SupabaseTypedClient,
} from "@/lib/supabase/types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "@/lib/supabase/repositories/shared";
import type { ArenaDuelRulesSnapshot } from "@/lib/arena/async-duel";
import { generateArenaShortCode, hashArenaSecret } from "@/lib/arena/invite-secrets";
import {
  ARENA_PARTY_GAME_SLUG,
  capacityForArenaRoomFormat,
  isArenaRoomFormat,
  isArenaRoomJoinStatus,
  isArenaRoomStatus,
  type ArenaRoomFormat,
  type ArenaRoomJoinStatus,
  type ArenaRoomStatus,
} from "@/lib/arena/party";

export type { ArenaRoomMemberRecord, ArenaRoomRecord };

export type ArenaRoomSecrets = {
  shortCode: string;
  codeHash: string;
};

export type ArenaRoomPreview = {
  roomId: string;
  gameSlug: string;
  format: ArenaRoomFormat;
  status: ArenaRoomStatus;
  capacity: number;
  memberCount: number;
  hostLabel: string;
  rulesSnapshot: Record<string, unknown> | null;
};

export type ArenaRoomDisplayRow = {
  game: string;
  format: ArenaRoomFormat;
  status: ArenaRoomStatus;
  rulesLabel: string;
  currentAthlete: string | null;
  currentScore: number | null;
  nextAthlete: string | null;
  leaderboard: { rank: number | null; label: string; score: number | null }[];
  recordNotification: { label: string; score: number } | null;
};

export function issueArenaRoomSecrets(): ArenaRoomSecrets {
  const shortCode = generateArenaShortCode();
  return { shortCode, codeHash: hashArenaSecret(shortCode) };
}

export async function createArenaRoom(
  client: SupabaseTypedClient,
  input: {
    codeHash: string;
    format: ArenaRoomFormat;
    gameSlug?: string;
    capacity?: number;
    rulesSnapshot?: ArenaDuelRulesSnapshot | Record<string, unknown> | null;
  }
): Promise<string> {
  const { data, error } = await client.rpc("arena_create_room", {
    p_code_hash: input.codeHash,
    p_format: input.format,
    p_game_slug: input.gameSlug ?? ARENA_PARTY_GAME_SLUG,
    p_capacity: input.capacity ?? capacityForArenaRoomFormat(input.format),
    p_rules_snapshot: (input.rulesSnapshot ?? {}) as Json,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to create arena room: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function previewArenaRoom(
  client: SupabaseTypedClient,
  codeHash: string
): Promise<ArenaRoomPreview | null> {
  const { data, error } = await client.rpc("arena_preview_room", {
    p_code_hash: codeHash,
  });
  if (error) {
    throw new Error(`Unable to preview arena room: ${error.message}`);
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  if (!isArenaRoomFormat(row.format) || !isArenaRoomStatus(row.status)) return null;
  return {
    roomId: row.room_id,
    gameSlug: row.game_slug,
    format: row.format,
    status: row.status,
    capacity: row.capacity,
    memberCount: row.member_count,
    hostLabel: row.host_label,
    rulesSnapshot:
      row.rules_snapshot &&
      typeof row.rules_snapshot === "object" &&
      !Array.isArray(row.rules_snapshot)
        ? (row.rules_snapshot as Record<string, unknown>)
        : null,
  };
}

export async function joinArenaRoom(
  client: SupabaseTypedClient,
  codeHash: string
): Promise<{ result: ArenaRoomJoinStatus; roomId: string | null }> {
  const { data, error } = await client.rpc("arena_join_room", {
    p_code_hash: codeHash,
  });
  if (error) {
    throw new Error(`Unable to join arena room: ${error.message}`);
  }
  const row = Array.isArray(data) ? data[0] : data;
  const result =
    row && typeof row.result === "string" && isArenaRoomJoinStatus(row.result)
      ? row.result
      : "invalid";
  return {
    result,
    roomId: row && typeof row.room_id === "string" ? row.room_id : null,
  };
}

export async function startArenaRoom(
  client: SupabaseTypedClient,
  roomId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_start_room", {
    p_room_id: roomId,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to start arena room: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function playAgainArenaRoom(
  client: SupabaseTypedClient,
  input: { roomId: string; codeHash: string }
): Promise<string> {
  const { data, error } = await client.rpc("arena_play_again", {
    p_room_id: input.roomId,
    p_code_hash: input.codeHash,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to play again: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function hostCompleteArenaRoom(
  client: SupabaseTypedClient,
  roomId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_host_complete_room", {
    p_room_id: roomId,
  });
  if (error) {
    throw new Error(`Unable to complete arena room: ${error.message}`);
  }
  return typeof data === "string" ? data : "invalid";
}

/**
 * Close the current turn with no score. The database decides who may do this:
 * the athlete up (no_score_taken), the host (host_skipped), or anyone in the
 * room once the turn clock runs out (turn_timeout). It never writes a score.
 */
export async function resolveArenaRoomTurn(
  client: SupabaseTypedClient,
  input: { roomId: string; reason: ArenaRoomTurnOutcomeReason }
): Promise<string> {
  const { data, error } = await client.rpc("arena_room_resolve_turn", {
    p_room_id: input.roomId,
    p_reason: input.reason,
  });
  if (error) {
    throw new Error(`Unable to resolve arena room turn: ${error.message}`);
  }
  return typeof data === "string" ? data : "invalid";
}

export async function rotateArenaRoomCode(
  client: SupabaseTypedClient,
  input: { roomId: string; codeHash: string }
): Promise<void> {
  const { error } = await client.rpc("arena_rotate_room_code", {
    p_room_id: input.roomId,
    p_code_hash: input.codeHash,
  });
  if (error) {
    throw new Error(`Unable to rotate room code: ${error.message}`);
  }
}

export async function leaveArenaRoom(
  client: SupabaseTypedClient,
  roomId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_leave_room", {
    p_room_id: roomId,
  });
  if (error) {
    throw new Error(`Unable to leave arena room: ${error.message}`);
  }
  return typeof data === "string" ? data : "invalid";
}

export async function cancelArenaRoom(
  client: SupabaseTypedClient,
  roomId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_cancel_room", {
    p_room_id: roomId,
  });
  if (error) {
    throw new Error(`Unable to cancel arena room: ${error.message}`);
  }
  return typeof data === "string" ? data : "invalid";
}

export async function getArenaRoom(
  client: SupabaseTypedClient,
  roomId: string
): Promise<ArenaRoomRecord | null> {
  const { data, error } = await client
    .from("arena_rooms")
    .select("*")
    .eq("id", roomId)
    .maybeSingle();
  if (error) {
    throw new Error(`Unable to load arena room: ${error.message}`);
  }
  return data;
}

export async function listArenaRoomMembers(
  client: SupabaseTypedClient,
  roomId: string
): Promise<ArenaRoomMemberRecord[]> {
  const { data, error } = await client
    .from("arena_room_members")
    .select("*")
    .eq("room_id", roomId)
    .order("seed_order", { ascending: true });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena room members");
}

export async function listArenaRoomsForAthlete(
  client: SupabaseTypedClient,
  input: { athleteId: string; limit?: number }
): Promise<ArenaRoomRecord[]> {
  const { data: memberRows, error: memberError } = await client
    .from("arena_room_members")
    .select("room_id")
    .eq("athlete_id", input.athleteId)
    .order("created_at", { ascending: false })
    .limit(input.limit ?? 20);
  if (memberError) {
    throw new Error(`Unable to list arena rooms: ${memberError.message}`);
  }
  const roomIds = [...new Set((memberRows ?? []).map((row) => row.room_id))];
  if (roomIds.length === 0) return [];
  const { data, error } = await client
    .from("arena_rooms")
    .select("*")
    .in("id", roomIds)
    .order("created_at", { ascending: false });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena rooms");
}

export async function getArenaRoomDisplay(
  client: SupabaseTypedClient,
  roomId: string
): Promise<ArenaRoomDisplayRow | null> {
  const { data, error } = await client.rpc("arena_room_display", {
    p_room_id: roomId,
  });
  if (error) {
    throw new Error(`Unable to load arena display: ${error.message}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const row = data as Record<string, unknown>;
  if (typeof row.game !== "string") return null;
  if (typeof row.format !== "string" || !isArenaRoomFormat(row.format)) return null;
  if (typeof row.status !== "string" || !isArenaRoomStatus(row.status)) return null;
  const leaderboard = Array.isArray(row.leaderboard)
    ? row.leaderboard.flatMap((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const item = entry as Record<string, unknown>;
        if (typeof item.label !== "string") return [];
        return [
          {
            rank: typeof item.rank === "number" ? item.rank : null,
            label: item.label,
            score: typeof item.score === "number" ? item.score : null,
          },
        ];
      })
    : [];
  const record =
    row.recordNotification &&
    typeof row.recordNotification === "object" &&
    !Array.isArray(row.recordNotification)
      ? (row.recordNotification as Record<string, unknown>)
      : null;
  return {
    game: row.game,
    format: row.format,
    status: row.status,
    rulesLabel: typeof row.rulesLabel === "string" ? row.rulesLabel : "",
    currentAthlete: typeof row.currentAthlete === "string" ? row.currentAthlete : null,
    currentScore: typeof row.currentScore === "number" ? row.currentScore : null,
    nextAthlete: typeof row.nextAthlete === "string" ? row.nextAthlete : null,
    leaderboard,
    recordNotification:
      record && typeof record.label === "string" && typeof record.score === "number"
        ? { label: record.label, score: record.score }
        : null,
  };
}

export async function requireArenaRoom(
  client: SupabaseTypedClient,
  roomId: string
): Promise<ArenaRoomRecord> {
  const room = await getArenaRoom(client, roomId);
  return assertSupabaseSingleResult(room, null, "Unable to load arena room");
}
