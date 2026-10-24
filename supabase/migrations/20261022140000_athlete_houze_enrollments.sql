create table if not exists public.athlete_houze_enrollments (
  vanta_user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null check (status in ('pending', 'linked', 'disconnected')),
  houze_identity_id text,
  connected_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.athlete_houze_enrollments enable row level security;

drop policy if exists "Athletes read own Houze enrollment" on public.athlete_houze_enrollments;
create policy "Athletes read own Houze enrollment"
on public.athlete_houze_enrollments
for select
to authenticated
using ((select auth.uid()) = vanta_user_id);

drop policy if exists "Athletes insert own Houze enrollment" on public.athlete_houze_enrollments;

drop policy if exists "Athletes update own Houze enrollment" on public.athlete_houze_enrollments;


-- Linkage is a server acknowledgement, never a user-editable claim.
revoke all on public.athlete_houze_enrollments from anon, authenticated;
grant select on public.athlete_houze_enrollments to authenticated;
grant select, insert, update, delete on public.athlete_houze_enrollments to service_role;
