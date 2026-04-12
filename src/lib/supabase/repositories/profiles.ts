import type {
  AthleteProfileRecord,
  CoachProfileRecord,
  InsertDto,
  ProfileRecord,
  SupabaseTypedClient,
  TeamAthleteRecord,
  TeamCoachRecord,
  TeamRecord,
} from "../types";
import { assertSupabaseResult } from "./shared";

export interface AthleteProfileBundle {
  profile: ProfileRecord;
  athleteProfile: AthleteProfileRecord;
  teamMemberships: TeamAthleteRecord[];
}

export interface CoachProfileBundle {
  profile: ProfileRecord;
  coachProfile: CoachProfileRecord;
  teamMemberships: TeamCoachRecord[];
}

export interface CoachRosterAthlete {
  profile: ProfileRecord;
  athleteProfile: AthleteProfileRecord;
  teamMembership: TeamAthleteRecord;
  team: TeamRecord | null;
}

export async function getProfileById(
  client: SupabaseTypedClient,
  profileId: string
) {
  const { data, error } = await client
    .from("profiles")
    .select("*")
    .eq("id", profileId)
    .maybeSingle();

  return assertSupabaseResult(data, error, "Unable to fetch profile");
}

export async function upsertProfile(
  client: SupabaseTypedClient,
  input: InsertDto<"profiles">
) {
  const { data, error } = await client
    .from("profiles")
    .upsert(input)
    .select("*")
    .single();

  return assertSupabaseResult(data, error, "Unable to upsert profile");
}

export async function upsertAthleteProfile(
  client: SupabaseTypedClient,
  input: InsertDto<"athlete_profiles">
) {
  const { data, error } = await client
    .from("athlete_profiles")
    .upsert(input)
    .select("*")
    .single();

  return assertSupabaseResult(
    data,
    error,
    "Unable to upsert athlete profile"
  );
}

export async function upsertCoachProfile(
  client: SupabaseTypedClient,
  input: InsertDto<"coach_profiles">
) {
  const { data, error } = await client
    .from("coach_profiles")
    .upsert(input)
    .select("*")
    .single();

  return assertSupabaseResult(data, error, "Unable to upsert coach profile");
}

export async function getAthleteProfileBundle(
  client: SupabaseTypedClient,
  athleteId: string
): Promise<AthleteProfileBundle | null> {
  const [profile, athleteProfile, memberships] = await Promise.all([
    getProfileById(client, athleteId),
    client
      .from("athlete_profiles")
      .select("*")
      .eq("id", athleteId)
      .maybeSingle(),
    client.from("team_athletes").select("*").eq("athlete_id", athleteId),
  ]);

  const athleteProfileRow = assertSupabaseResult(
    athleteProfile.data,
    athleteProfile.error,
    "Unable to fetch athlete profile"
  );
  const membershipRows = assertSupabaseResult(
    memberships.data ?? [],
    memberships.error,
    "Unable to fetch athlete team memberships"
  );

  if (!profile || !athleteProfileRow) {
    return null;
  }

  return {
    profile,
    athleteProfile: athleteProfileRow,
    teamMemberships: membershipRows,
  };
}

export async function getCoachProfileBundle(
  client: SupabaseTypedClient,
  coachId: string
): Promise<CoachProfileBundle | null> {
  const [profile, coachProfile, memberships] = await Promise.all([
    getProfileById(client, coachId),
    client.from("coach_profiles").select("*").eq("id", coachId).maybeSingle(),
    client.from("team_coaches").select("*").eq("coach_id", coachId),
  ]);

  const coachProfileRow = assertSupabaseResult(
    coachProfile.data,
    coachProfile.error,
    "Unable to fetch coach profile"
  );
  const membershipRows = assertSupabaseResult(
    memberships.data ?? [],
    memberships.error,
    "Unable to fetch coach team memberships"
  );

  if (!profile || !coachProfileRow) {
    return null;
  }

  return {
    profile,
    coachProfile: coachProfileRow,
    teamMemberships: membershipRows,
  };
}

export async function listCoachRoster(
  client: SupabaseTypedClient,
  coachId: string
): Promise<CoachRosterAthlete[]> {
  const { data: coachMemberships, error: coachMembershipError } = await client
    .from("team_coaches")
    .select("*")
    .eq("coach_id", coachId)
    .eq("is_active", true);

  const memberships = assertSupabaseResult(
    coachMemberships ?? [],
    coachMembershipError,
    "Unable to fetch coach team memberships"
  );

  if (memberships.length === 0) {
    return [];
  }

  const teamIds = memberships.map((membership) => membership.team_id);
  const [{ data: teamAthletes, error: teamAthletesError }, { data: teams, error: teamsError }] =
    await Promise.all([
      client
        .from("team_athletes")
        .select("*")
        .in("team_id", teamIds)
        .eq("is_active", true),
      client.from("teams").select("*").in("id", teamIds),
    ]);

  const athleteMemberships = assertSupabaseResult(
    teamAthletes ?? [],
    teamAthletesError,
    "Unable to fetch team athletes"
  );
  const teamRows = assertSupabaseResult(
    teams ?? [],
    teamsError,
    "Unable to fetch teams"
  );

  if (athleteMemberships.length === 0) {
    return [];
  }

  const athleteIds = Array.from(
    new Set(athleteMemberships.map((row) => row.athlete_id))
  );
  const [{ data: athleteProfiles, error: athleteProfilesError }, { data: profiles, error: profilesError }] =
    await Promise.all([
      client.from("athlete_profiles").select("*").in("id", athleteIds),
      client.from("profiles").select("*").in("id", athleteIds),
    ]);

  const athleteProfileRows = assertSupabaseResult(
    athleteProfiles ?? [],
    athleteProfilesError,
    "Unable to fetch roster athlete profiles"
  );
  const profileRows = assertSupabaseResult(
    profiles ?? [],
    profilesError,
    "Unable to fetch roster profiles"
  );

  const teamById = new Map(teamRows.map((row) => [row.id, row]));
  const athleteProfileById = new Map(
    athleteProfileRows.map((row) => [row.id, row])
  );
  const profileById = new Map(profileRows.map((row) => [row.id, row]));

  return athleteMemberships.flatMap((teamMembership) => {
    const athleteProfile = athleteProfileById.get(teamMembership.athlete_id);
    const profile = profileById.get(teamMembership.athlete_id);

    if (!athleteProfile || !profile) {
      return [];
    }

    return [
      {
        profile,
        athleteProfile,
        teamMembership,
        team: teamById.get(teamMembership.team_id) ?? null,
      },
    ];
  });
}
