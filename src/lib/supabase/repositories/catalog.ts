import type {
  CueDefinitionRecord,
  FaultDefinitionRecord,
  InsertDto,
  MovementProfileRecord,
  ScoringModelRecord,
  SupabaseTypedClient,
} from "../types";
import { assertSupabaseResult } from "./shared";

export interface MovementCatalogBundle {
  movement: MovementProfileRecord;
  scoringModels: ScoringModelRecord[];
  faultDefinitions: FaultDefinitionRecord[];
  cueDefinitions: CueDefinitionRecord[];
}

export async function listMovementProfiles(client: SupabaseTypedClient) {
  const { data, error } = await client
    .from("movement_profiles")
    .select("*")
    .order("phase", { ascending: true })
    .order("name", { ascending: true });

  return assertSupabaseResult(data ?? [], error, "Unable to list movements");
}

export async function upsertMovementProfiles(
  client: SupabaseTypedClient,
  movements: InsertDto<"movement_profiles">[]
) {
  if (movements.length === 0) {
    return [];
  }

  const { data, error } = await client
    .from("movement_profiles")
    .upsert(movements)
    .select("*");

  return assertSupabaseResult(data ?? [], error, "Unable to upsert movements");
}

export async function upsertScoringModels(
  client: SupabaseTypedClient,
  scoringModels: InsertDto<"scoring_models">[]
) {
  if (scoringModels.length === 0) {
    return [];
  }

  const { data, error } = await client
    .from("scoring_models")
    .upsert(scoringModels, {
      onConflict: "movement_id,version",
    })
    .select("*");

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to upsert scoring models"
  );
}

export async function upsertFaultDefinitions(
  client: SupabaseTypedClient,
  faults: InsertDto<"fault_definitions">[]
) {
  if (faults.length === 0) {
    return [];
  }

  const { data, error } = await client
    .from("fault_definitions")
    .upsert(faults)
    .select("*");

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to upsert fault definitions"
  );
}

export async function upsertCueDefinitions(
  client: SupabaseTypedClient,
  cues: InsertDto<"cue_definitions">[]
) {
  if (cues.length === 0) {
    return [];
  }

  const { data, error } = await client
    .from("cue_definitions")
    .upsert(cues)
    .select("*");

  return assertSupabaseResult(data ?? [], error, "Unable to upsert cues");
}

export async function getMovementCatalogBundle(
  client: SupabaseTypedClient,
  movementId: string
): Promise<MovementCatalogBundle | null> {
  const [movement, scoringModels, faults, cues] = await Promise.all([
    client
      .from("movement_profiles")
      .select("*")
      .eq("id", movementId)
      .maybeSingle(),
    client.from("scoring_models").select("*").eq("movement_id", movementId),
    client.from("fault_definitions").select("*").eq("movement_id", movementId),
    client.from("cue_definitions").select("*").eq("movement_id", movementId),
  ]);

  const movementRow = assertSupabaseResult(
    movement.data,
    movement.error,
    "Unable to fetch movement profile"
  );

  if (!movementRow) {
    return null;
  }

  return {
    movement: movementRow,
    scoringModels: assertSupabaseResult(
      scoringModels.data ?? [],
      scoringModels.error,
      "Unable to fetch scoring models"
    ),
    faultDefinitions: assertSupabaseResult(
      faults.data ?? [],
      faults.error,
      "Unable to fetch fault definitions"
    ),
    cueDefinitions: assertSupabaseResult(
      cues.data ?? [],
      cues.error,
      "Unable to fetch cue definitions"
    ),
  };
}
