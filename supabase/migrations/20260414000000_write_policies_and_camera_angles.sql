-- ─────────────────────────────────────────────────────────────────────────────
-- Migration: write policies + camera_angle enum extension
-- Author: launch-hardening pass
-- Date: 2026-04-14
--
-- What this migration does:
--   1. Adds front_45 / rear_45 values to the camera_angle enum so the DB
--      accepts every angle available in the capture UI and API validator.
--   2. Adds INSERT/UPDATE/DELETE write policies for the tables that receive
--      app-driven mutations but previously had SELECT-only policies:
--        • rep_analyses        (INSERT + UPDATE)
--        • metric_scores       (INSERT + DELETE for replace operations)
--        • detected_faults     (INSERT + DELETE for replace operations)
--        • recommended_cues    (INSERT + DELETE for replace operations)
--        • session_scores      (INSERT + UPDATE)
--        • trend_scores        (INSERT)
--        • achievements        (INSERT)
--   3. Adds a self-assign INSERT policy for missions so athletes can bootstrap
--      their own mission queue when no coach is assigned.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. Extend camera_angle enum ───────────────────────────────────────────────

alter type public.camera_angle add value if not exists 'front_45';
alter type public.camera_angle add value if not exists 'rear_45';

-- ── 2. rep_analyses write policies ───────────────────────────────────────────

drop policy if exists "rep_analyses_insert" on public.rep_analyses;
create policy "rep_analyses_insert"
on public.rep_analyses
for insert
to authenticated
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "rep_analyses_update" on public.rep_analyses;
create policy "rep_analyses_update"
on public.rep_analyses
for update
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
)
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

-- ── 3. metric_scores write policies (INSERT + DELETE for replace) ─────────────

drop policy if exists "metric_scores_insert" on public.metric_scores;
create policy "metric_scores_insert"
on public.metric_scores
for insert
to authenticated
with check (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = metric_scores.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

drop policy if exists "metric_scores_delete" on public.metric_scores;
create policy "metric_scores_delete"
on public.metric_scores
for delete
to authenticated
using (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = metric_scores.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

-- ── 4. detected_faults write policies ────────────────────────────────────────

drop policy if exists "detected_faults_insert" on public.detected_faults;
create policy "detected_faults_insert"
on public.detected_faults
for insert
to authenticated
with check (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = detected_faults.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

drop policy if exists "detected_faults_delete" on public.detected_faults;
create policy "detected_faults_delete"
on public.detected_faults
for delete
to authenticated
using (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = detected_faults.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

-- ── 5. recommended_cues write policies ───────────────────────────────────────

drop policy if exists "recommended_cues_insert" on public.recommended_cues;
create policy "recommended_cues_insert"
on public.recommended_cues
for insert
to authenticated
with check (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = recommended_cues.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

drop policy if exists "recommended_cues_delete" on public.recommended_cues;
create policy "recommended_cues_delete"
on public.recommended_cues
for delete
to authenticated
using (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = recommended_cues.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

-- ── 6. session_scores write policies ─────────────────────────────────────────

drop policy if exists "session_scores_insert" on public.session_scores;
create policy "session_scores_insert"
on public.session_scores
for insert
to authenticated
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "session_scores_update" on public.session_scores;
create policy "session_scores_update"
on public.session_scores
for update
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
)
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

-- ── 7. trend_scores write policy ─────────────────────────────────────────────

drop policy if exists "trend_scores_insert" on public.trend_scores;
create policy "trend_scores_insert"
on public.trend_scores
for insert
to authenticated
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

-- ── 8. achievements write policy ─────────────────────────────────────────────

drop policy if exists "achievements_insert" on public.achievements;
create policy "achievements_insert"
on public.achievements
for insert
to authenticated
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

-- ── 9. missions self-assign policy ───────────────────────────────────────────
-- Allows athletes to create self-managed missions (coach_id = athlete_id = auth.uid())
-- used by the analysis pipeline when no external coach is linked.

drop policy if exists "missions_insert_self_assign" on public.missions;
create policy "missions_insert_self_assign"
on public.missions
for insert
to authenticated
with check (
  coach_id = auth.uid()
  and athlete_id = auth.uid()
);
