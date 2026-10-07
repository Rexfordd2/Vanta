import type { Json } from "@/lib/supabase/database.types";
import type {
  ArenaEventMemberRecord,
  ArenaEventRecord,
  SupabaseTypedClient,
} from "@/lib/supabase/types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "@/lib/supabase/repositories/shared";
import { generateArenaShortCode, hashArenaSecret } from "@/lib/arena/invite-secrets";
import {
  ARENA_EVENT_DEFAULT_CAPACITY,
  ARENA_EVENT_DEFAULT_FINALISTS,
  clampArenaEventCapacity,
  clampArenaEventFinalists,
  isArenaEventFormat,
  isArenaEventJoinStatus,
  isArenaEventStatus,
  sanitizeArenaSponsorLabel,
  type ArenaEventFormat,
  type ArenaEventJoinStatus,
  type ArenaEventStatus,
} from "@/lib/arena/event-ui";

export type { ArenaEventMemberRecord, ArenaEventRecord };

export type ArenaEventSecrets = {
  shortCode: string;
  codeHash: string;
};

export type ArenaEventPreview = {
  eventId: string;
  name: string;
  locationLabel: string;
  format: ArenaEventFormat;
  status: ArenaEventStatus;
  capacity: number;
  memberCount: number;
  startsAt: string;
  endsAt: string;
  hostLabel: string;
  gamesOffered: string[];
};

export type ArenaEventDisplayRow = {
  eventName: string;
  locationLabel: string;
  format: ArenaEventFormat;
  status: ArenaEventStatus;
  game: string;
  phaseLabel: string;
  currentAthlete: string | null;
  currentScore: number | null;
  nextAthlete: string | null;
  leaderboard: { rank: number | null; label: string; score: number | null }[];
  recordNotification: { label: string; score: number } | null;
  sponsorLabel: string | null;
  venueAudioCues: boolean;
};

export function issueArenaEventSecrets(): ArenaEventSecrets {
  const shortCode = generateArenaShortCode();
  return { shortCode, codeHash: hashArenaSecret(shortCode) };
}

export async function createArenaEvent(
  client: SupabaseTypedClient,
  input: {
    codeHash: string;
    name: string;
    locationLabel: string;
    startsAt: string;
    endsAt: string;
    format: ArenaEventFormat;
    games: string[];
    capacity?: number;
    finalistCount?: number;
    genericDisplay?: boolean;
    sponsorLabel?: string | null;
    venueAudioCues?: boolean;
    rulesSnapshot?: Record<string, unknown> | null;
  }
): Promise<string> {
  const { data, error } = await client.rpc("arena_create_event", {
    p_code_hash: input.codeHash,
    p_name: input.name,
    p_location_label: input.locationLabel,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_format: input.format,
    p_games: input.games,
    p_capacity: clampArenaEventCapacity(input.capacity ?? ARENA_EVENT_DEFAULT_CAPACITY),
    p_finalist_count: clampArenaEventFinalists(
      input.finalistCount ?? ARENA_EVENT_DEFAULT_FINALISTS
    ),
    p_generic_display: input.genericDisplay === true,
    p_sponsor_label: sanitizeArenaSponsorLabel(input.sponsorLabel),
    p_venue_audio_cues: input.venueAudioCues === true,
    p_rules_snapshot: (input.rulesSnapshot ?? {}) as Json,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to create arena event: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function previewArenaEvent(
  client: SupabaseTypedClient,
  codeHash: string
): Promise<ArenaEventPreview | null> {
  const { data, error } = await client.rpc("arena_preview_event", {
    p_code_hash: codeHash,
  });
  if (error) throw new Error(`Unable to preview arena event: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const item = row as Record<string, unknown>;
  if (typeof item.event_id !== "string") return null;
  if (typeof item.format !== "string" || !isArenaEventFormat(item.format)) return null;
  if (typeof item.status !== "string" || !isArenaEventStatus(item.status)) return null;
  return {
    eventId: item.event_id,
    name: typeof item.name === "string" ? item.name : "Arena event",
    locationLabel: typeof item.location_label === "string" ? item.location_label : "",
    format: item.format,
    status: item.status,
    capacity: typeof item.capacity === "number" ? item.capacity : 24,
    memberCount: typeof item.member_count === "number" ? item.member_count : 0,
    startsAt: typeof item.starts_at === "string" ? item.starts_at : "",
    endsAt: typeof item.ends_at === "string" ? item.ends_at : "",
    hostLabel: typeof item.host_label === "string" ? item.host_label : "Athlete",
    gamesOffered: Array.isArray(item.games_offered)
      ? item.games_offered.filter((game): game is string => typeof game === "string")
      : [],
  };
}

export async function joinArenaEvent(
  client: SupabaseTypedClient,
  codeHash: string
): Promise<{ result: ArenaEventJoinStatus; eventId: string | null }> {
  const { data, error } = await client.rpc("arena_join_event", {
    p_code_hash: codeHash,
  });
  if (error) throw new Error(`Unable to join arena event: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  const result = row && typeof row === "object" ? (row as { result?: string }).result : null;
  const eventId =
    row && typeof row === "object" ? (row as { event_id?: string | null }).event_id : null;
  if (!result || !isArenaEventJoinStatus(result)) {
    return { result: "invalid", eventId: eventId ?? null };
  }
  return { result, eventId: eventId ?? null };
}

export async function getArenaEvent(
  client: SupabaseTypedClient,
  eventId: string
): Promise<ArenaEventRecord | null> {
  const { data, error } = await client
    .from("arena_events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(`Unable to load arena event: ${error.message}`);
  return data;
}

export async function listArenaEventsForAthlete(
  client: SupabaseTypedClient,
  input: { athleteId: string; limit?: number }
): Promise<ArenaEventRecord[]> {
  const { data: memberRows, error: memberError } = await client
    .from("arena_event_members")
    .select("event_id")
    .eq("athlete_id", input.athleteId)
    .order("created_at", { ascending: false })
    .limit(input.limit ?? 12);
  if (memberError) {
    throw new Error(`Unable to list arena events: ${memberError.message}`);
  }
  const eventIds = [...new Set((memberRows ?? []).map((row) => row.event_id))];
  if (eventIds.length === 0) return [];
  const { data, error } = await client
    .from("arena_events")
    .select("*")
    .in("id", eventIds)
    .order("created_at", { ascending: false });
  return assertSupabaseResult(data ?? [], error, "Unable to list arena events");
}

export async function listArenaEventMembers(
  client: SupabaseTypedClient,
  eventId: string
): Promise<ArenaEventMemberRecord[]> {
  const { data, error } = await client
    .from("arena_event_members")
    .select("*")
    .eq("event_id", eventId)
    .order("seed_order", { ascending: true });
  return assertSupabaseResult(data ?? [], error, "Unable to list event members");
}

export async function startArenaEventGame(
  client: SupabaseTypedClient,
  eventId: string,
  gameSlug: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_start_event_game", {
    p_event_id: eventId,
    p_game_slug: gameSlug,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to start event game: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function closeArenaEventGame(
  client: SupabaseTypedClient,
  eventId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_close_event_game", {
    p_event_id: eventId,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to close event game: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function flagArenaEventResult(
  client: SupabaseTypedClient,
  input: { eventId: string; resultId: string; kind: "flagged" | "disqualified"; reason: string }
): Promise<string> {
  const { data, error } = await client.rpc("arena_flag_event_result", {
    p_event_id: input.eventId,
    p_result_id: input.resultId,
    p_kind: input.kind,
    p_reason: input.reason,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to flag event result: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function advanceArenaEventFinalists(
  client: SupabaseTypedClient,
  eventId: string
): Promise<number> {
  const { data, error } = await client.rpc("arena_advance_finalists", {
    p_event_id: eventId,
  });
  if (error || typeof data !== "number") {
    throw new Error(`Unable to advance finalists: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function endArenaEvent(
  client: SupabaseTypedClient,
  eventId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_end_event", { p_event_id: eventId });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to end event: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function setArenaEventAudio(
  client: SupabaseTypedClient,
  eventId: string,
  enabled: boolean
): Promise<string> {
  const { data, error } = await client.rpc("arena_set_event_audio", {
    p_event_id: eventId,
    p_enabled: enabled,
  });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to update event audio: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function rotateArenaEventCode(
  client: SupabaseTypedClient,
  input: { eventId: string; codeHash: string }
): Promise<void> {
  const { error } = await client.rpc("arena_rotate_event_code", {
    p_event_id: input.eventId,
    p_code_hash: input.codeHash,
  });
  if (error) throw new Error(`Unable to rotate event code: ${error.message}`);
}

export async function leaveArenaEvent(
  client: SupabaseTypedClient,
  eventId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_leave_event", { p_event_id: eventId });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to leave event: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function cancelArenaEvent(
  client: SupabaseTypedClient,
  eventId: string
): Promise<string> {
  const { data, error } = await client.rpc("arena_cancel_event", { p_event_id: eventId });
  if (error || typeof data !== "string") {
    throw new Error(`Unable to cancel event: ${error?.message ?? "unknown"}`);
  }
  return data;
}

export async function getArenaEventDisplay(
  client: SupabaseTypedClient,
  eventId: string
): Promise<ArenaEventDisplayRow | null> {
  const { data, error } = await client.rpc("arena_event_display", {
    p_event_id: eventId,
  });
  if (error) throw new Error(`Unable to load event display: ${error.message}`);
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const row = data as Record<string, unknown>;
  if (typeof row.eventName !== "string") return null;
  if (typeof row.format !== "string" || !isArenaEventFormat(row.format)) return null;
  if (typeof row.status !== "string" || !isArenaEventStatus(row.status)) return null;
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
    eventName: row.eventName,
    locationLabel: typeof row.locationLabel === "string" ? row.locationLabel : "",
    format: row.format,
    status: row.status,
    game: typeof row.game === "string" ? row.game : "just-lift",
    phaseLabel: typeof row.phaseLabel === "string" ? row.phaseLabel : "",
    currentAthlete: typeof row.currentAthlete === "string" ? row.currentAthlete : null,
    currentScore: typeof row.currentScore === "number" ? row.currentScore : null,
    nextAthlete: typeof row.nextAthlete === "string" ? row.nextAthlete : null,
    leaderboard,
    recordNotification:
      record && typeof record.label === "string" && typeof record.score === "number"
        ? { label: record.label, score: record.score }
        : null,
    sponsorLabel: typeof row.sponsorLabel === "string" ? row.sponsorLabel : null,
    venueAudioCues: row.venueAudioCues === true,
  };
}

export async function listArenaEventFlags(
  client: SupabaseTypedClient,
  eventId: string
) {
  const { data, error } = await client
    .from("arena_event_flags")
    .select("*")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false });
  return assertSupabaseResult(data ?? [], error, "Unable to list event flags");
}

export { assertSupabaseSingleResult };
