-- Coach comments foundation for MVP4.
-- Adds rep-linked coach comment history with RLS.

create table if not exists public.coach_comments (
  id uuid primary key default gen_random_uuid(),
  rep_capture_id uuid references public.rep_captures (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  coach_id uuid not null references public.coach_profiles (id) on delete cascade,
  body text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists coach_comments_rep_capture_id_idx
  on public.coach_comments (rep_capture_id, created_at);
create index if not exists coach_comments_athlete_id_idx
  on public.coach_comments (athlete_id, created_at desc);
create index if not exists coach_comments_coach_id_idx
  on public.coach_comments (coach_id, created_at desc);

drop trigger if exists set_coach_comments_updated_at on public.coach_comments;
create trigger set_coach_comments_updated_at
before update on public.coach_comments
for each row execute function public.set_updated_at();

alter table public.coach_comments enable row level security;

drop policy if exists "coach_comments_select" on public.coach_comments;
create policy "coach_comments_select"
on public.coach_comments
for select
to authenticated
using (
  coach_id = auth.uid()
  or athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "coach_comments_insert" on public.coach_comments;
create policy "coach_comments_insert"
on public.coach_comments
for insert
to authenticated
with check (
  coach_id = auth.uid()
  and public.is_assigned_athlete(athlete_id)
);

drop policy if exists "coach_comments_update" on public.coach_comments;
create policy "coach_comments_update"
on public.coach_comments
for update
to authenticated
using (coach_id = auth.uid())
with check (coach_id = auth.uid());
