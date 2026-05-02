import type { MusicBankTrackRecord, SupabaseTypedClient } from "../types";
import { assertSupabaseResult } from "./shared";

function isMissingMusicBankTracksTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  const message =
    "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
  return code === "42P01" || message.toLowerCase().includes("music_bank_tracks");
}

export async function listActiveMusicBankTracks(
  client: SupabaseTypedClient
): Promise<MusicBankTrackRecord[]> {
  const { data, error } = await client
    .from("music_bank_tracks")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });

  if (error && isMissingMusicBankTracksTable(error)) {
    return [];
  }

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to list music bank tracks"
  );
}
