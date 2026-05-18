import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

export type SpotifyTrackBpmCacheSource = "spotify_audio_features" | "fallback";

export type SpotifyTrackBpmCacheRow =
  Database["public"]["Tables"]["spotify_track_bpm_cache"]["Row"];

export async function getSpotifyTrackBpmCacheBatch(
  admin: SupabaseClient<Database>,
  trackIds: string[]
): Promise<Map<string, SpotifyTrackBpmCacheRow>> {
  const map = new Map<string, SpotifyTrackBpmCacheRow>();
  if (trackIds.length === 0) return map;
  const { data, error } = await admin
    .from("spotify_track_bpm_cache")
    .select("track_id,bpm,source,updated_at")
    .in("track_id", trackIds);
  if (error || !data) return map;
  for (const row of data) {
    map.set(row.track_id, row);
  }
  return map;
}

export async function upsertSpotifyTrackBpmCache(
  admin: SupabaseClient<Database>,
  input: {
    trackId: string;
    bpm: number;
    source: SpotifyTrackBpmCacheSource;
  }
): Promise<void> {
  const { error } = await admin.from("spotify_track_bpm_cache").upsert(
    {
      track_id: input.trackId,
      bpm: input.bpm,
      source: input.source,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "track_id" }
  );
  if (error) {
    console.error(
      JSON.stringify({
        scope: "vanta.spotify",
        stage: "bpm_cache_upsert_failed",
        message: error.message?.slice(0, 200) ?? "unknown",
      })
    );
  }
}

export async function getCommunitySpotifyBpmFromMusicTracks(
  admin: SupabaseClient<Database>,
  spotifyTrackId: string
): Promise<number | null> {
  const { data, error } = await admin
    .from("music_tracks")
    .select("bpm")
    .eq("provider", "spotify")
    .eq("provider_track_id", spotifyTrackId)
    .not("bpm", "is", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data?.bpm) return null;
  const n = typeof data.bpm === "number" ? data.bpm : Number(data.bpm);
  return Number.isFinite(n) ? n : null;
}
