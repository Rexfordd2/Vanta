-- Training games beta hardening migration.
-- Ensures challenge_attempts exists with RLS/policies in environments where
-- earlier local-only migration may not have been applied.

create table if not exists public.challenge_attempts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  rep_analysis_id uuid references public.rep_analyses (id) on delete set null,
  challenge_slug text not null,
  challenge_name text not null,
  exercise_type text not null,
  target_bpm numeric(5,1) not null,
  rhythm_score numeric(5,1),
  tempo_accuracy numeric(5,1),
  movement_score numeric(5,1),
  velocity_avg_mps numeric(6,3),
  fatigue_drop_percent numeric(6,3),
  source text not null check (source in ('pose', 'velocity', 'heuristic', 'demo', 'unavailable')),
  confidence numeric(4,3) not null default 0,
  raw_output jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists challenge_attempts_athlete_created_idx
  on public.challenge_attempts (athlete_id, created_at desc);

create index if not exists challenge_attempts_athlete_slug_idx
  on public.challenge_attempts (athlete_id, challenge_slug, created_at desc);

create index if not exists challenge_attempts_rep_analysis_idx
  on public.challenge_attempts (rep_analysis_id);

drop trigger if exists set_challenge_attempts_updated_at on public.challenge_attempts;
create trigger set_challenge_attempts_updated_at
before update on public.challenge_attempts
for each row execute function public.set_updated_at();

alter table public.challenge_attempts enable row level security;

drop policy if exists "challenge_attempts_select" on public.challenge_attempts;
create policy "challenge_attempts_select"
on public.challenge_attempts
for select
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "challenge_attempts_insert_self" on public.challenge_attempts;
create policy "challenge_attempts_insert_self"
on public.challenge_attempts
for insert
to authenticated
with check (
  athlete_id = auth.uid()
);

drop policy if exists "challenge_attempts_update_self" on public.challenge_attempts;
create policy "challenge_attempts_update_self"
on public.challenge_attempts
for update
to authenticated
using (athlete_id = auth.uid())
with check (athlete_id = auth.uid());
