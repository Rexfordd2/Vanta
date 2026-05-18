-- ─────────────────────────────────────────────────────────────────────────────
-- Migration: workout video / analysis RLS + storage hardening + BPM cache lockdown
-- Date: 2026-05-13
--
-- Domain mapping (existing tables — no parallel workout_videos / video_grades tables):
--   • Workout videos      → public.rep_captures (video_path, storage_bucket, athlete_id)
--   • Processing results  → public.rep_analyses (+ metric_scores, faults, cues, pose_frames)
--   • Grades (scores)     → rep_captures.primary_score / rep_band + rep_analyses row
--   • Spotify BPM cache   → public.spotify_track_bpm_cache (global, server-only)
--
-- Goals:
--   1. Expose user_id as a generated alias of athlete_id for clearer RLS docs and indexes.
--   2. Tighten Storage writes so only the owning athlete JWT can INSERT/UPDATE objects, while
--      reads/deletes still allow assigned coaches (coach workspace + cleanup) per product
--      team flows. Path shape must match the app: {user_id}/{session_id}/{rep_id}/...
--   3. Document that service_role / background workers bypass RLS — no extra DB policies.
--   4. Explicitly deny PostgREST access to spotify_track_bpm_cache for anon/authenticated
--      (table already had RLS on with zero permissive policies; this makes intent obvious).
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. UUID segment helper (matches storage_path_athlete_id regex) ────────────

create or replace function public.is_uuid_path_segment(segment text)
returns boolean
language sql
immutable
as $$
  select segment is not null
    and segment ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
$$;

comment on function public.is_uuid_path_segment(text) is
  'Used by storage path validators; must stay aligned with public.storage_path_athlete_id.';

-- rep-videos: {athleteId}/{sessionId}/{repCaptureId}/{filename}
create or replace function public.storage_rep_videos_path_valid(object_name text)
returns boolean
language sql
immutable
as $$
  select
    coalesce(cardinality(parts), 0) >= 4
    and public.is_uuid_path_segment(parts[1])
    and public.is_uuid_path_segment(parts[2])
    and public.is_uuid_path_segment(parts[3])
  from (select string_to_array(object_name, '/')::text[] as parts) s;
$$;

comment on function public.storage_rep_videos_path_valid(text) is
  'Ensures workout video objects follow user_id/session_id/rep_id/file so uploads cannot target arbitrary prefixes.';

-- rep-thumbnails: {athleteId}/{sessionId}/{repCaptureId}/thumbnail/{filename}
create or replace function public.storage_rep_thumbnails_path_valid(object_name text)
returns boolean
language sql
immutable
as $$
  select
    coalesce(cardinality(parts), 0) >= 5
    and public.is_uuid_path_segment(parts[1])
    and public.is_uuid_path_segment(parts[2])
    and public.is_uuid_path_segment(parts[3])
    and lower(parts[4]) = 'thumbnail'
  from (select string_to_array(object_name, '/')::text[] as parts) s;
$$;

comment on function public.storage_rep_thumbnails_path_valid(text) is
  'Mirrors buildRepThumbnailPath: fourth segment must be "thumbnail".';

-- ── 2. user_id generated column (alias of athlete_id) + indexes ───────────────

alter table public.rep_captures
  add column if not exists user_id uuid generated always as (athlete_id) stored;

comment on column public.rep_captures.user_id is
  'Generated alias of athlete_id (= auth user id). Use in policies/docs as “owning user”; keeps workout_videos semantics without duplicating data.';

create index if not exists rep_captures_user_id_idx on public.rep_captures (user_id);

alter table public.rep_analyses
  add column if not exists user_id uuid generated always as (athlete_id) stored;

comment on column public.rep_analyses.user_id is
  'Generated alias of athlete_id for the athlete who owns this processing result / grade row.';

create index if not exists rep_analyses_user_id_idx on public.rep_analyses (user_id);

-- ── 3. Storage: private buckets remain non-public (no anon policies here) ────
--
-- Read: athlete sees own tree; assigned coach can read for coaching (not a public URL/share).
-- Insert/Update: only the athlete may write under their prefix — keeps uploads working with the
-- browser anon key without ever exposing service_role to the client.
-- Delete: athlete or assigned coach (orphan cleanup / retry flows).

drop policy if exists "rep_videos_read" on storage.objects;
create policy "rep_videos_read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'rep-videos'
  and public.storage_path_athlete_id(name) is not null
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);
-- Note: Reads intentionally do not require storage_rep_videos_path_valid so older
-- shallow paths (if any) still resolve; writes enforce full {user}/{session}/{rep}/file shape.

drop policy if exists "rep_videos_insert" on storage.objects;
create policy "rep_videos_insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'rep-videos'
  and public.storage_rep_videos_path_valid(name)
  and public.storage_path_athlete_id(name) = auth.uid()
);

drop policy if exists "rep_videos_update" on storage.objects;
create policy "rep_videos_update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'rep-videos'
  and public.storage_rep_videos_path_valid(name)
  and public.storage_path_athlete_id(name) = auth.uid()
)
with check (
  bucket_id = 'rep-videos'
  and public.storage_rep_videos_path_valid(name)
  and public.storage_path_athlete_id(name) = auth.uid()
);

drop policy if exists "rep_videos_delete" on storage.objects;
create policy "rep_videos_delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'rep-videos'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

drop policy if exists "rep_thumbnails_read" on storage.objects;
create policy "rep_thumbnails_read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'rep-thumbnails'
  and public.storage_path_athlete_id(name) is not null
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

drop policy if exists "rep_thumbnails_insert" on storage.objects;
create policy "rep_thumbnails_insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'rep-thumbnails'
  and public.storage_rep_thumbnails_path_valid(name)
  and public.storage_path_athlete_id(name) = auth.uid()
);

drop policy if exists "rep_thumbnails_update" on storage.objects;
create policy "rep_thumbnails_update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'rep-thumbnails'
  and public.storage_rep_thumbnails_path_valid(name)
  and public.storage_path_athlete_id(name) = auth.uid()
)
with check (
  bucket_id = 'rep-thumbnails'
  and public.storage_rep_thumbnails_path_valid(name)
  and public.storage_path_athlete_id(name) = auth.uid()
);

drop policy if exists "rep_thumbnails_delete" on storage.objects;
create policy "rep_thumbnails_delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'rep-thumbnails'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

-- ── 4. Spotify BPM cache — explicit client denial (service_role still bypasses RLS) ─

drop policy if exists "spotify_track_bpm_cache_deny_anon" on public.spotify_track_bpm_cache;
create policy "spotify_track_bpm_cache_deny_anon"
on public.spotify_track_bpm_cache
for all
to anon
using (false)
with check (false);

comment on policy "spotify_track_bpm_cache_deny_anon" on public.spotify_track_bpm_cache is
  'Global Spotify BPM cache is server-only via service role; anon must not read or mutate.';

drop policy if exists "spotify_track_bpm_cache_deny_authenticated" on public.spotify_track_bpm_cache;
create policy "spotify_track_bpm_cache_deny_authenticated"
on public.spotify_track_bpm_cache
for all
to authenticated
using (false)
with check (false);

comment on policy "spotify_track_bpm_cache_deny_authenticated" on public.spotify_track_bpm_cache is
  'Same as anon: no direct client access — avoids accidental exposure if a permissive policy is added later.';

comment on table public.spotify_track_bpm_cache is
  'Shared Spotify track BPM cache; accessed only from Next.js server with SUPABASE_SERVICE_ROLE_KEY.';
