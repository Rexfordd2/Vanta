-- Private bucket for athlete-uploaded MP3 music tracks (Phase 6D).
-- Path convention: {athlete_id}/{track_id}/{filename}.mp3 — first segment must match auth.uid().

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'music-tracks',
  'music-tracks',
  false,
  20971520,
  array['audio/mpeg', 'audio/mp3']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Owner-only access (uploaded tracks default to visibility = private).
drop policy if exists "music_tracks_storage_read" on storage.objects;
create policy "music_tracks_storage_read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'music-tracks'
  and public.storage_path_athlete_id(name) = auth.uid()
);

drop policy if exists "music_tracks_storage_insert" on storage.objects;
create policy "music_tracks_storage_insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'music-tracks'
  and public.storage_path_athlete_id(name) = auth.uid()
);

drop policy if exists "music_tracks_storage_update" on storage.objects;
create policy "music_tracks_storage_update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'music-tracks'
  and public.storage_path_athlete_id(name) = auth.uid()
)
with check (
  bucket_id = 'music-tracks'
  and public.storage_path_athlete_id(name) = auth.uid()
);

drop policy if exists "music_tracks_storage_delete" on storage.objects;
create policy "music_tracks_storage_delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'music-tracks'
  and public.storage_path_athlete_id(name) = auth.uid()
);
