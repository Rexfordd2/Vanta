-- PROPOSED, NOT APPLIED.
-- Stores V2 measurement records, V2 scores, correction verdicts and coach
-- correction assignments so that rankings, personal bests and movement
-- history can use V2 results instead of recomputing them on the device.
--
-- This file is deliberately outside supabase/migrations so no tool applies it.
-- Applying it is a founder decision (see docs/VANTA_V2_RELEASE_PLAN.md).
-- It is additive only: no existing table, column, policy or function changes,
-- and V1 reads and writes keep working whether or not it is applied.
--
-- Rollback: drop the three tables (section at the end). No V1 data is touched.

-- 1. One V2 result per stored rep and engine version ----------------------
create table if not exists public.rep_v2_results (
  id uuid primary key default gen_random_uuid(),
  rep_capture_id uuid not null references public.rep_captures (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  measurement_schema_version text not null,
  measurement_engine_version text not null,
  measurement_profile_id text not null,
  measurement_profile_version text not null,
  scoring_version text not null,
  scoring_profile_id text not null,
  scoring_profile_version text not null,
  camera_view text not null,
  score_status text not null check (score_status in ('scored', 'withheld', 'review', 'measurements_only')),
  overall_score numeric(5,2),
  confidence numeric(4,3),
  measurement_record jsonb not null,
  score_result jsonb not null,
  computed_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  unique (rep_capture_id, measurement_engine_version, scoring_version)
);

create index if not exists rep_v2_results_athlete_idx
  on public.rep_v2_results (athlete_id, scoring_profile_id, computed_at desc);

-- 2. Retry verdicts (did the correction work, beyond measurement error) ----
create table if not exists public.rep_v2_correction_verdicts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  before_rep_capture_id uuid not null references public.rep_captures (id) on delete cascade,
  after_rep_capture_id uuid not null references public.rep_captures (id) on delete cascade,
  criterion_id text not null,
  outcome text not null check (outcome in ('achieved', 'held', 'improved', 'within_uncertainty', 'regressed', 'not_comparable', 'not_measured')),
  change numeric,
  uncertainty numeric,
  recommendation text not null check (recommendation in ('retry', 'review', 'progress', 'rest', 'recapture')),
  progression_version text not null,
  verdict jsonb not null,
  computed_at timestamptz not null default timezone('utc', now()),
  unique (before_rep_capture_id, after_rep_capture_id, criterion_id, progression_version)
);

-- 3. Coach-assigned correction targets (Vanta Trials, Coach OS) ------------
create table if not exists public.coach_correction_assignments (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references auth.users (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  scoring_profile_id text not null,
  criterion_id text not null,
  cue text,
  status text not null default 'active' check (status in ('active', 'achieved', 'withdrawn')),
  coach_decision text check (coach_decision in ('retry', 'review', 'progress', 'rest', 'recapture')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists coach_correction_assignments_athlete_idx
  on public.coach_correction_assignments (athlete_id, status, created_at desc);

create trigger coach_correction_assignments_set_updated_at
before update on public.coach_correction_assignments
for each row execute function public.set_updated_at();

-- Row level security: athletes see their own rows, assigned coaches see their
-- athletes' rows. Results and verdicts are written only by the athlete's own
-- session (the device computes them); nobody updates or deletes them from the
-- client, so a stored result can't be edited after the fact.
alter table public.rep_v2_results enable row level security;
alter table public.rep_v2_correction_verdicts enable row level security;
alter table public.coach_correction_assignments enable row level security;

create policy "rep_v2_results_select" on public.rep_v2_results
for select to authenticated
using (athlete_id = auth.uid() or public.is_assigned_athlete(athlete_id));

create policy "rep_v2_results_insert" on public.rep_v2_results
for insert to authenticated
with check (
  athlete_id = auth.uid()
  and exists (
    select 1 from public.rep_captures rc
    where rc.id = rep_capture_id and rc.athlete_id = auth.uid()
  )
);

create policy "rep_v2_correction_verdicts_select" on public.rep_v2_correction_verdicts
for select to authenticated
using (athlete_id = auth.uid() or public.is_assigned_athlete(athlete_id));

create policy "rep_v2_correction_verdicts_insert" on public.rep_v2_correction_verdicts
for insert to authenticated
with check (
  athlete_id = auth.uid()
  and exists (select 1 from public.rep_captures rc where rc.id = before_rep_capture_id and rc.athlete_id = auth.uid())
  and exists (select 1 from public.rep_captures rc where rc.id = after_rep_capture_id and rc.athlete_id = auth.uid())
);

create policy "coach_correction_assignments_select" on public.coach_correction_assignments
for select to authenticated
using (coach_id = auth.uid() or athlete_id = auth.uid());

create policy "coach_correction_assignments_insert" on public.coach_correction_assignments
for insert to authenticated
with check (coach_id = auth.uid() and public.is_assigned_athlete(athlete_id));

create policy "coach_correction_assignments_update" on public.coach_correction_assignments
for update to authenticated
using (coach_id = auth.uid() and public.is_assigned_athlete(athlete_id))
with check (coach_id = auth.uid() and public.is_assigned_athlete(athlete_id));

-- Rollback (run only to remove this migration) -----------------------------
-- drop table if exists public.coach_correction_assignments;
-- drop table if exists public.rep_v2_correction_verdicts;
-- drop table if exists public.rep_v2_results;
