-- Preview-only Clerk identity schema.
-- Do not place this file in supabase/migrations. `supabase db push --linked`
-- targets the linked project, which is production, and must not apply it.
-- Apply only through scripts/identity/apply-clerk-preview.mjs after the
-- preview guard accepts the target.

create schema if not exists preview_private;

revoke all on schema preview_private from public, anon, authenticated;
grant usage on schema preview_private to authenticated;

create table if not exists public.preview_profiles (
  id uuid primary key,
  full_name text not null,
  synthetic boolean not null default true,
  check (synthetic)
);

create table if not exists public.preview_clerk_links (
  id uuid primary key default gen_random_uuid(),
  clerk_sub text not null,
  profile_id uuid not null references public.preview_profiles (id),
  linked_by text not null,
  linked_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (clerk_sub !~* '@'),
  check (linked_by in ('pairing_code', 'operator'))
);

create unique index if not exists preview_clerk_links_active_uidx
  on public.preview_clerk_links (clerk_sub)
  where revoked_at is null;

create table if not exists public.preview_role_grants (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.preview_profiles (id),
  role text not null check (role in ('athlete', 'coach', 'guardian', 'admin')),
  granted_by text not null,
  revoked_at timestamptz
);

create unique index if not exists preview_role_grants_active_uidx
  on public.preview_role_grants (profile_id, role)
  where revoked_at is null;

create table if not exists public.preview_teams (
  id uuid primary key,
  name text not null
);

create table if not exists public.preview_team_coaches (
  team_id uuid not null references public.preview_teams (id),
  coach_id uuid not null references public.preview_profiles (id),
  is_active boolean not null default true,
  primary key (team_id, coach_id)
);

create table if not exists public.preview_team_athletes (
  team_id uuid not null references public.preview_teams (id),
  athlete_id uuid not null references public.preview_profiles (id),
  is_active boolean not null default true,
  primary key (team_id, athlete_id)
);

create table if not exists public.preview_reps (
  id uuid primary key,
  athlete_id uuid not null references public.preview_profiles (id),
  label text not null
);

alter table public.preview_profiles enable row level security;
alter table public.preview_clerk_links enable row level security;
alter table public.preview_role_grants enable row level security;
alter table public.preview_teams enable row level security;
alter table public.preview_team_coaches enable row level security;
alter table public.preview_team_athletes enable row level security;
alter table public.preview_reps enable row level security;

alter table public.preview_profiles force row level security;
alter table public.preview_clerk_links force row level security;
alter table public.preview_role_grants force row level security;
alter table public.preview_teams force row level security;
alter table public.preview_team_coaches force row level security;
alter table public.preview_team_athletes force row level security;
alter table public.preview_reps force row level security;

revoke all on table
  public.preview_profiles,
  public.preview_clerk_links,
  public.preview_role_grants,
  public.preview_teams,
  public.preview_team_coaches,
  public.preview_team_athletes,
  public.preview_reps
from public, anon, authenticated;

grant select on public.preview_profiles, public.preview_reps to authenticated;

create or replace function preview_private.clerk_sub()
returns text
language sql
stable
security definer
set search_path = preview_private, public
as $$
  select nullif(auth.jwt() ->> 'sub', '')
$$;

create or replace function preview_private.profile_id()
returns uuid
language sql
stable
security definer
set search_path = preview_private, public
as $$
  select link.profile_id
  from public.preview_clerk_links link
  where link.clerk_sub = preview_private.clerk_sub()
    and link.revoked_at is null
$$;

create or replace function preview_private.app_role()
returns text
language sql
stable
security definer
set search_path = preview_private, public
as $$
  select grant_row.role
  from public.preview_role_grants grant_row
  where grant_row.profile_id = preview_private.profile_id()
    and grant_row.revoked_at is null
    and grant_row.role in ('athlete', 'coach', 'guardian', 'admin')
  order by grant_row.role
  limit 1
$$;

create or replace function preview_private.can_read_athlete(target_athlete uuid)
returns boolean
language sql
stable
security definer
set search_path = preview_private, public
as $$
  select
    preview_private.profile_id() is not null
    and preview_private.app_role() is distinct from 'admin'
    and (
      (
        preview_private.app_role() = 'athlete'
        and preview_private.profile_id() = target_athlete
      )
      or (
        preview_private.app_role() = 'coach'
        and exists (
          select 1
          from public.preview_team_coaches coach_row
          join public.preview_team_athletes athlete_row
            on athlete_row.team_id = coach_row.team_id
          where coach_row.coach_id = preview_private.profile_id()
            and coach_row.is_active
            and athlete_row.athlete_id = target_athlete
            and athlete_row.is_active
        )
      )
    )
$$;

revoke all on function preview_private.clerk_sub() from public, anon, authenticated;
revoke all on function preview_private.profile_id() from public, anon, authenticated;
revoke all on function preview_private.app_role() from public, anon, authenticated;
revoke all on function preview_private.can_read_athlete(uuid) from public, anon;

grant execute on function preview_private.can_read_athlete(uuid) to authenticated;
grant execute on function preview_private.profile_id() to authenticated;
grant execute on function preview_private.app_role() to authenticated;

create or replace function preview_private.object_athlete_id(object_name text)
returns uuid
language sql
immutable
as $$
  select case
    when split_part(object_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      then split_part(object_name, '/', 1)::uuid
    else null
  end
$$;

revoke all on function preview_private.object_athlete_id(text) from public, anon;
grant execute on function preview_private.object_athlete_id(text) to authenticated;

create or replace function public.preview_session_probe()
returns table (postgres_role text, clerk_sub text, app_role text)
language sql
stable
security invoker
set search_path = preview_private, public
as $$
  select auth.role(), auth.jwt() ->> 'sub', preview_private.app_role()
$$;

revoke all on function public.preview_session_probe() from public, anon;
grant execute on function public.preview_session_probe() to authenticated;

drop policy if exists preview_reps_read on public.preview_reps;
create policy preview_reps_read
on public.preview_reps
for select
to authenticated
using (preview_private.can_read_athlete(athlete_id));

drop policy if exists preview_profiles_read on public.preview_profiles;
create policy preview_profiles_read
on public.preview_profiles
for select
to authenticated
using (preview_private.can_read_athlete(id) or id = preview_private.profile_id());

insert into storage.buckets (id, name, public)
values ('rep-videos', 'rep-videos', false)
on conflict (id) do update set public = false;

drop policy if exists preview_clerk_rep_videos_read on storage.objects;
create policy preview_clerk_rep_videos_read
on storage.objects
for select
to authenticated
using (
  bucket_id = 'rep-videos'
  and preview_private.can_read_athlete(preview_private.object_athlete_id(name))
);

drop policy if exists preview_clerk_rep_videos_insert on storage.objects;
create policy preview_clerk_rep_videos_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'rep-videos'
  and preview_private.app_role() = 'athlete'
  and preview_private.object_athlete_id(name) = preview_private.profile_id()
);

drop policy if exists preview_clerk_rep_videos_update on storage.objects;
create policy preview_clerk_rep_videos_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'rep-videos'
  and preview_private.app_role() = 'athlete'
  and preview_private.object_athlete_id(name) = preview_private.profile_id()
)
with check (
  bucket_id = 'rep-videos'
  and preview_private.app_role() = 'athlete'
  and preview_private.object_athlete_id(name) = preview_private.profile_id()
);

insert into public.preview_profiles (id, full_name)
values
  ('11111111-1111-4111-8111-111111111111', 'Synthetic Athlete A'),
  ('22222222-2222-4222-8222-222222222222', 'Synthetic Athlete B'),
  ('33333333-3333-4333-8333-333333333333', 'Synthetic Coach A'),
  ('44444444-4444-4444-8444-444444444444', 'Synthetic Coach B'),
  ('55555555-5555-4555-8555-555555555555', 'Synthetic Administrator'),
  ('66666666-6666-4666-8666-666666666666', 'Synthetic Guardian A'),
  ('77777777-7777-4777-8777-777777777777', 'Synthetic Guardian B')
on conflict (id) do nothing;

insert into public.preview_role_grants (profile_id, role, granted_by)
select profile_id, role, 'preview-seed'
from (
  values
    ('11111111-1111-4111-8111-111111111111'::uuid, 'athlete'),
    ('22222222-2222-4222-8222-222222222222'::uuid, 'athlete'),
    ('33333333-3333-4333-8333-333333333333'::uuid, 'coach'),
    ('44444444-4444-4444-8444-444444444444'::uuid, 'coach'),
    ('55555555-5555-4555-8555-555555555555'::uuid, 'admin'),
    ('66666666-6666-4666-8666-666666666666'::uuid, 'guardian'),
    ('77777777-7777-4777-8777-777777777777'::uuid, 'guardian')
) as seed(profile_id, role)
where not exists (
  select 1
  from public.preview_role_grants existing
  where existing.profile_id = seed.profile_id
    and existing.role = seed.role
    and existing.revoked_at is null
);

insert into public.preview_teams (id, name)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Synthetic Team North'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Synthetic Team South')
on conflict (id) do nothing;

insert into public.preview_team_coaches (team_id, coach_id)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '44444444-4444-4444-8444-444444444444')
on conflict (team_id, coach_id) do nothing;

insert into public.preview_team_athletes (team_id, athlete_id)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222')
on conflict (team_id, athlete_id) do nothing;

insert into public.preview_reps (id, athlete_id, label)
values
  ('88888888-8888-4888-8888-888888888881', '11111111-1111-4111-8111-111111111111', 'north-rep'),
  ('88888888-8888-4888-8888-888888888882', '22222222-2222-4222-8222-222222222222', 'south-rep')
on conflict (id) do nothing;
