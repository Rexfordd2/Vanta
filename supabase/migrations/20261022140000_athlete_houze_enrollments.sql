create table if not exists public.athlete_houze_enrollments (
  vanta_user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null check (status in ('pending', 'linked', 'disconnected')),
  houze_identity_id text,
  connected_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.athlete_houze_enrollments enable row level security;

drop policy if exists "Athletes read own Houze enrollment" on public.athlete_houze_enrollments;
create policy "Athletes read own Houze enrollment"
on public.athlete_houze_enrollments
for select
to authenticated
using ((select auth.uid()) = vanta_user_id);

drop policy if exists "Athletes insert own Houze enrollment" on public.athlete_houze_enrollments;
create policy "Athletes insert own Houze enrollment"
on public.athlete_houze_enrollments
for insert
to authenticated
with check ((select auth.uid()) = vanta_user_id);

drop policy if exists "Athletes update own Houze enrollment" on public.athlete_houze_enrollments;
create policy "Athletes update own Houze enrollment"
on public.athlete_houze_enrollments
for update
to authenticated
using ((select auth.uid()) = vanta_user_id)
with check ((select auth.uid()) = vanta_user_id);
