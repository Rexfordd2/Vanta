-- Server-side cache for Spotify track BPM (from audio features or aggregated imports).
-- Accessed only via service role from Next.js server actions (RLS enabled, no client policies).

create table if not exists public.spotify_track_bpm_cache (
  track_id text primary key,
  bpm numeric(6, 2) not null,
  source text not null,
  updated_at timestamptz not null default timezone('utc', now()),
  constraint spotify_track_bpm_cache_source_check check (
    source in ('spotify_audio_features', 'fallback')
  ),
  constraint spotify_track_bpm_cache_bpm_positive check (bpm > 0)
);

create index if not exists spotify_track_bpm_cache_updated_at_idx
  on public.spotify_track_bpm_cache (updated_at desc);

alter table public.spotify_track_bpm_cache enable row level security;
