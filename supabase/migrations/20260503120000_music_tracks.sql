-- Music tracks catalog (manual, future SoundCloud/upload/etc.). RLS: no anon; no broad public read.
-- App presets seeded here (bypasses RLS). User-owned rows: creator CRUD only when not app preset.

create table if not exists public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles (id) on delete set null,
  provider text not null default 'manual',
  provider_track_id text,
  title text not null,
  artist text,
  bpm numeric,
  duration_ms integer,
  artwork_url text,
  preview_url text,
  embed_url text,
  external_url text,
  storage_path text,
  playback_type text not null default 'none',
  rights_status text not null default 'unknown',
  license_label text,
  license_url text,
  movement_tags text[] not null default '{}'::text[],
  mood_tags text[] not null default '{}'::text[],
  visibility text not null default 'private',
  is_app_preset boolean not null default false,
  raw_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint music_tracks_provider_check check (
    provider in (
      'manual',
      'soundcloud',
      'uploaded_mp3',
      'royalty_free',
      'ai_generated',
      'app_preset'
    )
  ),
  constraint music_tracks_playback_type_check check (
    playback_type in ('none', 'external', 'embed', 'sdk', 'stream', 'upload')
  ),
  constraint music_tracks_visibility_check check (
    visibility in ('private', 'team', 'app')
  ),
  constraint music_tracks_rights_status_check check (
    rights_status in (
      'unknown',
      'user_provided',
      'licensed',
      'royalty_free',
      'app_owned',
      'restricted'
    )
  ),
  constraint music_tracks_duration_ms_non_negative check (
    duration_ms is null or duration_ms >= 0
  ),
  constraint music_tracks_storage_path_provider_check check (
    storage_path is null or provider = 'uploaded_mp3'
  )
);

create index if not exists music_tracks_provider_track_idx
  on public.music_tracks (provider, provider_track_id)
  where provider_track_id is not null;

create index if not exists music_tracks_created_by_idx on public.music_tracks (created_by);
create index if not exists music_tracks_visibility_idx on public.music_tracks (visibility);
create index if not exists music_tracks_is_app_preset_idx on public.music_tracks (is_app_preset);
create index if not exists music_tracks_bpm_idx on public.music_tracks (bpm);

create index if not exists music_tracks_movement_tags_gin_idx
  on public.music_tracks using gin (movement_tags);

create index if not exists music_tracks_mood_tags_gin_idx
  on public.music_tracks using gin (mood_tags);

drop trigger if exists set_music_tracks_updated_at on public.music_tracks;
create trigger set_music_tracks_updated_at
before update on public.music_tracks
for each row execute function public.set_updated_at();

alter table public.music_tracks enable row level security;

drop policy if exists "music_tracks_select_authenticated" on public.music_tracks;
create policy "music_tracks_select_authenticated"
on public.music_tracks
for select
to authenticated
using (
  is_app_preset = true
  or visibility = 'app'
  or created_by = auth.uid()
  or (
    visibility = 'team'
    and created_by is not null
    and (
      exists (
        select 1 from public.team_athletes v
        inner join public.team_athletes c on c.team_id = v.team_id
        where v.athlete_id = auth.uid()
          and c.athlete_id = music_tracks.created_by
          and v.is_active
          and c.is_active
      )
      or exists (
        select 1 from public.team_coaches tc
        inner join public.team_athletes ta on ta.team_id = tc.team_id
        where tc.coach_id = auth.uid()
          and tc.is_active
          and ta.is_active
          and ta.athlete_id = music_tracks.created_by
      )
      or exists (
        select 1 from public.team_athletes ta
        inner join public.team_coaches tc on tc.team_id = ta.team_id
        where ta.athlete_id = auth.uid()
          and ta.is_active
          and tc.is_active
          and tc.coach_id = music_tracks.created_by
      )
    )
  )
);

drop policy if exists "music_tracks_insert_own" on public.music_tracks;
create policy "music_tracks_insert_own"
on public.music_tracks
for insert
to authenticated
with check (
  created_by = auth.uid()
  and is_app_preset = false
);

drop policy if exists "music_tracks_update_own" on public.music_tracks;
create policy "music_tracks_update_own"
on public.music_tracks
for update
to authenticated
using (
  created_by = auth.uid()
  and is_app_preset = false
)
with check (
  created_by = auth.uid()
  and is_app_preset = false
);

drop policy if exists "music_tracks_delete_own" on public.music_tracks;
create policy "music_tracks_delete_own"
on public.music_tracks
for delete
to authenticated
using (
  created_by = auth.uid()
  and is_app_preset = false
);

-- App presets (migration runs as superuser; not insertable/updatable by normal users via RLS).
insert into public.music_tracks (
  created_by,
  provider,
  title,
  artist,
  bpm,
  visibility,
  is_app_preset,
  rights_status,
  playback_type,
  movement_tags,
  mood_tags,
  raw_metadata
)
select null, 'app_preset', 'Pocket 88', 'Vanta', 88, 'app', true, 'app_owned', 'none',
  array['pocket']::text[], array[]::text[], '{"seed": true}'::jsonb
where not exists (
  select 1 from public.music_tracks t
  where t.is_app_preset = true and t.provider = 'app_preset' and t.title = 'Pocket 88'
);

insert into public.music_tracks (
  created_by,
  provider,
  title,
  artist,
  bpm,
  visibility,
  is_app_preset,
  rights_status,
  playback_type,
  movement_tags,
  mood_tags,
  raw_metadata
)
select null, 'app_preset', 'Groove 100', 'Vanta', 100, 'app', true, 'app_owned', 'none',
  array['groove']::text[], array[]::text[], '{"seed": true}'::jsonb
where not exists (
  select 1 from public.music_tracks t
  where t.is_app_preset = true and t.provider = 'app_preset' and t.title = 'Groove 100'
);

insert into public.music_tracks (
  created_by,
  provider,
  title,
  artist,
  bpm,
  visibility,
  is_app_preset,
  rights_status,
  playback_type,
  movement_tags,
  mood_tags,
  raw_metadata
)
select null, 'app_preset', 'Drive 120', 'Vanta', 120, 'app', true, 'app_owned', 'none',
  array['drive']::text[], array[]::text[], '{"seed": true}'::jsonb
where not exists (
  select 1 from public.music_tracks t
  where t.is_app_preset = true and t.provider = 'app_preset' and t.title = 'Drive 120'
);
