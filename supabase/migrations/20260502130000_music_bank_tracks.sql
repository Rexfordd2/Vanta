-- Music Bank catalog: curated tracks for metronome / future audio sources.
-- Rows are maintained via migrations or service role; authenticated clients have SELECT only.

do $$
begin
  if not exists (select 1 from pg_type where typname = 'music_track_source') then
    create type public.music_track_source as enum ('manual');
  end if;
end
$$;

create table if not exists public.music_bank_tracks (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  title text not null,
  artist_credit text,
  source public.music_track_source not null default 'manual',
  external_ref text,
  audio_url text,
  bpm numeric(6, 2),
  duration_ms integer,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint music_bank_tracks_slug_key unique (slug),
  constraint music_bank_tracks_duration_ms_non_negative check (
    duration_ms is null or duration_ms >= 0
  )
);

create index if not exists music_bank_tracks_active_sort_idx
  on public.music_bank_tracks (is_active, sort_order, id);

drop trigger if exists set_music_bank_tracks_updated_at on public.music_bank_tracks;
create trigger set_music_bank_tracks_updated_at
before update on public.music_bank_tracks
for each row execute function public.set_updated_at();

alter table public.music_bank_tracks enable row level security;

drop policy if exists "music_bank_tracks_select_active" on public.music_bank_tracks;
create policy "music_bank_tracks_select_active"
on public.music_bank_tracks
for select
to authenticated
using (is_active = true);

-- Seed manual tracks (audio_url null until licensed assets are wired).
insert into public.music_bank_tracks (
  slug,
  title,
  artist_credit,
  source,
  bpm,
  sort_order,
  metadata
)
values
  (
    'bank-pocket-88',
    'Pocket 88',
    'Vanta Music Bank',
    'manual',
    88,
    10,
    '{"seed": true}'::jsonb
  ),
  (
    'bank-groove-100',
    'Groove 100',
    'Vanta Music Bank',
    'manual',
    100,
    20,
    '{"seed": true}'::jsonb
  ),
  (
    'bank-drive-120',
    'Drive 120',
    'Vanta Music Bank',
    'manual',
    120,
    30,
    '{"seed": true}'::jsonb
  )
on conflict (slug) do nothing;
