"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

import { FLAGS } from "@/config/feature-flags";
import { listPersonalChallengeAttemptsAction } from "@/app/app/actions";
import {
  groupArenaRankingBoards,
  isArenaOpponentMatchType,
  type ArenaRankingBoard,
} from "@/lib/arena/rankings";
import {
  buildArenaDisplayCard,
  eventRecordPlaceholder,
  listArenaEventRecords,
  listArenaPersonalBests,
  listArenaRoomRecords,
  venueRecordPlaceholder,
  countArenaGamesPlayed,
  type ArenaDisplayCard,
  type ArenaRecordAttempt,
  type ArenaRecordRow,
} from "@/lib/arena/records";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getProfileById } from "@/lib/supabase/repositories/profiles";
import {
  listArenaCompetitionMatchesForAthlete,
  listArenaMatchPlayersByMatchIds,
  listArenaMatchResultsByMatchIds,
  listArenaRoomsForAthlete,
} from "@/lib/arena/match-service";
import { AgeBandSchema, type AgeBand } from "@/lib/trust/age-band";

export type ArenaRankingsSnapshot = {
  identity: ArenaDisplayCard;
  opponentBoards: ArenaRankingBoard[];
  eventBoards: ArenaRankingBoard[];
  personalRecords: ArenaRecordRow[];
  roomRecords: ArenaRecordRow[];
  eventRecords: ArenaRecordRow[];
  venueRecord: ArenaRecordRow;
  hasEventAssociation: boolean;
};

function emptyIdentity(): ArenaDisplayCard {
  return {
    label: "Athlete",
    avatarUrl: null,
    gamesPlayed: 0,
    keyRecords: [],
    rankLater: true,
  };
}

function emptySnapshot(): ArenaRankingsSnapshot {
  return {
    identity: emptyIdentity(),
    opponentBoards: [],
    eventBoards: [],
    personalRecords: [],
    roomRecords: [],
    eventRecords: [eventRecordPlaceholder()],
    venueRecord: venueRecordPlaceholder(),
    hasEventAssociation: false,
  };
}

async function getOptionalUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await readSupabaseUser(supabase);
  return { supabase, user };
}

async function displayLabel(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  athleteId: string
): Promise<string> {
  const { data } = await supabase.rpc("arena_display_label", {
    p_athlete_id: athleteId,
  });
  return typeof data === "string" && data.trim() ? data : "Athlete";
}

async function loadSelfIdentity(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  athleteId: string
): Promise<{
  identity: { displayName: string | null; ageBand: AgeBand | null; profileSharingEnabled: boolean };
  avatarUrl: string | null;
}> {
  const [{ data: athleteRow }, profile] = await Promise.all([
    supabase
      .from("athlete_profiles")
      .select("display_name, settings")
      .eq("id", athleteId)
      .maybeSingle(),
    getProfileById(supabase, athleteId).catch(() => null),
  ]);
  const settings =
    athleteRow?.settings && typeof athleteRow.settings === "object" && !Array.isArray(athleteRow.settings)
      ? (athleteRow.settings as Record<string, unknown>)
      : {};
  const ageParsed = AgeBandSchema.safeParse(settings.age_band);
  return {
    identity: {
      displayName: athleteRow?.display_name ?? null,
      ageBand: ageParsed.success ? ageParsed.data : null,
      profileSharingEnabled:
        settings.profile_sharing_enabled === true ||
        settings.profile_sharing_enabled === "true",
    },
    avatarUrl: profile?.avatar_url ?? null,
  };
}

export async function loadArenaRankingsAction(): Promise<ArenaRankingsSnapshot> {
  if (!FLAGS.gameMode || FLAGS.demoMode) return emptySnapshot();
  const { supabase, user } = await getOptionalUser();
  if (!user) return emptySnapshot();

  try {
    const [matches, rooms, attempts, self] = await Promise.all([
      listArenaCompetitionMatchesForAthlete(supabase, { athleteId: user.id, limit: 40 }),
      listArenaRoomsForAthlete(supabase, { athleteId: user.id, limit: 20 }),
      listPersonalChallengeAttemptsAction(80).catch(() => [] as ArenaRecordAttempt[]),
      loadSelfIdentity(supabase, user.id),
    ]);

    const matchIds = matches.map((match) => match.id);
    const [players, results] = await Promise.all([
      listArenaMatchPlayersByMatchIds(supabase, matchIds),
      listArenaMatchResultsByMatchIds(supabase, matchIds),
    ]);

    const athleteIds = [...new Set(players.map((player) => player.athlete_id))];
    const labels = new Map<string, string>();
    await Promise.all(
      athleteIds.map(async (athleteId) => {
        labels.set(athleteId, await displayLabel(supabase, athleteId));
      })
    );

    const matchById = new Map(matches.map((match) => [match.id, match]));
    const opponentMatchIds = new Set(
      matches.filter((match) => isArenaOpponentMatchType(match.match_type)).map((match) => match.id)
    );

    const opponentRows = results.flatMap((result) => {
      if (!opponentMatchIds.has(result.match_id)) return [];
      return [
        {
          athleteId: result.athlete_id,
          label: labels.get(result.athlete_id) ?? "Athlete",
          score: result.score,
          measurementClass: result.measurement_class,
          comparableKey: result.comparable_key,
          completedAt: result.completed_at,
          leaderboardEligible: result.leaderboard_eligible,
        },
      ];
    });

    const opponentBoards = groupArenaRankingBoards({
      scope: "opponents",
      rows: opponentRows,
      viewerId: user.id,
    });

    const eventBoards: ArenaRankingBoard[] = [];
    const roomRecordInputs: {
      comparableKey: string;
      score: number | null;
      measurementClass: (typeof results)[number]["measurement_class"];
      holderLabel: string;
      roomId: string;
      leaderboardEligible?: boolean;
    }[] = [];
    for (const room of rooms) {
      if (!room.match_id) continue;
      const roomResults = results.filter((result) => result.match_id === room.match_id);
      const rows = roomResults.map((result) => ({
        athleteId: result.athlete_id,
        label: labels.get(result.athlete_id) ?? "Athlete",
        score: result.score,
        measurementClass: result.measurement_class,
        comparableKey: result.comparable_key,
        completedAt: result.completed_at,
        leaderboardEligible: result.leaderboard_eligible,
      }));
      eventBoards.push(
        ...groupArenaRankingBoards({
          scope: "room",
          rows,
          viewerId: user.id,
          roomId: room.id,
        })
      );
      for (const result of roomResults) {
        roomRecordInputs.push({
          comparableKey: result.comparable_key,
          score: result.score,
          measurementClass: result.measurement_class,
          holderLabel: labels.get(result.athlete_id) ?? "Athlete",
          roomId: room.id,
          leaderboardEligible: result.leaderboard_eligible,
        });
      }
    }

    const eventMatchResults = results.filter((result) => {
      const match = matchById.get(result.match_id);
      return match?.match_type === "event" || Boolean(match?.event_id);
    });
    const eventRecordRows = listArenaEventRecords(
      eventMatchResults.map((result) => {
        const match = matchById.get(result.match_id);
        return {
          comparableKey: result.comparable_key,
          score: result.score,
          measurementClass: result.measurement_class,
          holderLabel: labels.get(result.athlete_id) ?? "Athlete",
          eventId: match?.event_id ?? result.match_id,
          leaderboardEligible: result.leaderboard_eligible,
        };
      })
    );

    const eventTypeBoards = groupArenaRankingBoards({
      scope: "event",
      rows: eventMatchResults.map((result) => ({
        athleteId: result.athlete_id,
        label: labels.get(result.athlete_id) ?? "Athlete",
        score: result.score,
        measurementClass: result.measurement_class,
        comparableKey: result.comparable_key,
        completedAt: result.completed_at,
        leaderboardEligible: result.leaderboard_eligible,
      })),
      viewerId: user.id,
    });

    const personalRecords = listArenaPersonalBests(attempts);
    const roomRecords = listArenaRoomRecords(roomRecordInputs);
    const identity = buildArenaDisplayCard({
      identity: self.identity,
      avatarUrl: self.avatarUrl,
      records: personalRecords,
      gamesPlayed: countArenaGamesPlayed({
        attempts,
        matchGameSlugs: matches.map((match) => match.game_slug),
      }),
    });

    return {
      identity,
      opponentBoards,
      eventBoards: [...eventBoards, ...eventTypeBoards],
      personalRecords,
      roomRecords,
      eventRecords: eventRecordRows.length > 0 ? eventRecordRows : [eventRecordPlaceholder()],
      venueRecord: venueRecordPlaceholder(),
      hasEventAssociation: rooms.length > 0 || eventMatchResults.length > 0,
    };
  } catch {
    return emptySnapshot();
  }
}
