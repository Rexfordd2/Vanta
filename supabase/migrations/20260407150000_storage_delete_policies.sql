-- Storage DELETE policies for rep-videos and rep-thumbnails buckets.
--
-- These are absent from the initial schema migration because the upload flow
-- (B-02) does not yet call delete. They are added now so that:
--   1. Athletes can programmatically remove their own failed or superseded uploads.
--   2. A future admin/maintenance job can clean up orphaned objects using the
--      service role (which bypasses RLS regardless, but explicit policies prevent
--      accidental anonymous or wrong-user deletes).
--   3. The retry path (retryOfRepId) creates a new storage object per attempt;
--      without a delete policy those orphaned objects accumulate forever.
--
-- Scope mirrors the existing INSERT/UPDATE policies:
--   - Athlete can delete their own files (path prefix = auth.uid()).
--   - A coach who is assigned to that athlete can also delete (same check as reads).
-- Service-role deletes bypass RLS entirely and are not affected by this policy.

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
