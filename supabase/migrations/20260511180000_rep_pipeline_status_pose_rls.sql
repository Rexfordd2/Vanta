-- Pipeline stages on rep_captures.analysis_status (uploaded → processing → processed → grading → completed/…)
alter type public.analysis_status add value if not exists 'uploaded';
alter type public.analysis_status add value if not exists 'processed';
alter type public.analysis_status add value if not exists 'grading';

-- Athletes may replace pose frames for reps they own (server / client pipeline writes)
drop policy if exists "pose_frames_insert" on public.pose_frames;
create policy "pose_frames_insert"
on public.pose_frames
for insert
to authenticated
with check (
  exists (
    select 1
    from public.rep_captures rc
    where rc.id = pose_frames.rep_capture_id
      and (
        rc.athlete_id = auth.uid()
        or public.is_assigned_athlete(rc.athlete_id)
      )
  )
);

drop policy if exists "pose_frames_delete" on public.pose_frames;
create policy "pose_frames_delete"
on public.pose_frames
for delete
to authenticated
using (
  exists (
    select 1
    from public.rep_captures rc
    where rc.id = pose_frames.rep_capture_id
      and (
        rc.athlete_id = auth.uid()
        or public.is_assigned_athlete(rc.athlete_id)
      )
  )
);
