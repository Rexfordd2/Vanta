-- Isolated Clerk identity proof. Not a production migration.
-- Do not copy this file into supabase/migrations.
--
-- Clerk session tokens are not Supabase Auth UUIDs. auth.uid() stays null
-- for a Clerk subject such as user_.... Application rows keep their existing
-- UUID primary keys. A server-owned link table is the only bridge.
--
-- The JWT claim role=authenticated is the Postgres role. It is not
-- athlete, coach, or admin. Those grants live in proof.role_grants and
-- cannot be written by an end-user session.

create schema if not exists auth;
create schema if not exists proof;
create schema if not exists storage;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select auth.jwt() ->> 'role'
$$;

-- Matches Supabase: uid is only the subject when that subject is a UUID.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select case
    when coalesce(auth.jwt() ->> 'sub', '') ~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      then (auth.jwt() ->> 'sub')::uuid
    else null
  end
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin nosuperuser nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin nosuperuser nobypassrls;
  end if;
end
$$;

create table proof.profiles (
  id uuid primary key,
  email text not null,
  full_name text not null
);

create table proof.clerk_links (
  id uuid primary key default gen_random_uuid(),
  app text not null check (app in ('vanta', 'houze', 'gamespeed', 'nil_roster', 'nil_base')),
  clerk_sub text not null,
  profile_id uuid not null references proof.profiles (id),
  linked_by text not null,
  linked_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (clerk_sub !~* '@')
);

create unique index clerk_links_active_uidx
  on proof.clerk_links (app, clerk_sub)
  where revoked_at is null;

create table proof.role_grants (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references proof.profiles (id),
  role text not null check (role in ('athlete', 'coach', 'admin')),
  granted_by text not null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);

create unique index role_grants_active_uidx
  on proof.role_grants (profile_id, role)
  where revoked_at is null;

create table proof.teams (
  id uuid primary key,
  name text not null
);

create table proof.team_coaches (
  team_id uuid not null references proof.teams (id),
  coach_id uuid not null references proof.profiles (id),
  is_active boolean not null default true,
  primary key (team_id, coach_id)
);

create table proof.team_athletes (
  team_id uuid not null references proof.teams (id),
  athlete_id uuid not null references proof.profiles (id),
  is_active boolean not null default true,
  primary key (team_id, athlete_id)
);

create table proof.consent_grants (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references proof.profiles (id),
  grantee text not null check (grantee in ('coach_team', 'houze_report')),
  guardian_id uuid references proof.profiles (id),
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);

create table proof.reps (
  id uuid primary key,
  athlete_id uuid not null references proof.profiles (id),
  team_id uuid not null references proof.teams (id),
  label text not null
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null,
  unique (bucket_id, name)
);

create table proof.pairing_codes (
  code_hash text primary key,
  profile_id uuid not null references proof.profiles (id),
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create table proof.report_deliveries (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references proof.profiles (id),
  recipient_app text not null,
  nonce text not null unique,
  payload_hash text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create or replace function proof.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = proof, auth, pg_temp
as $$
  select l.profile_id
  from proof.clerk_links l
  where l.app = 'vanta'
    and l.clerk_sub = auth.jwt() ->> 'sub'
    and l.revoked_at is null
$$;

create or replace function proof.current_app_role()
returns text
language sql
stable
security definer
set search_path = proof, auth, pg_temp
as $$
  select g.role
  from proof.role_grants g
  where g.profile_id = proof.current_profile_id()
    and g.revoked_at is null
  order by case g.role when 'admin' then 0 when 'coach' then 1 else 2 end
  limit 1
$$;

create or replace function proof.consent_active(target_athlete uuid, target_grantee text)
returns boolean
language sql
stable
security definer
set search_path = proof, pg_temp
as $$
  select exists (
    select 1
    from proof.consent_grants c
    where c.athlete_id = target_athlete
      and c.grantee = target_grantee
      and c.revoked_at is null
      and (c.expires_at is null or c.expires_at > now())
  )
$$;

create or replace function proof.is_assigned_coach(target_athlete uuid)
returns boolean
language sql
stable
security definer
set search_path = proof, pg_temp
as $$
  select proof.current_app_role() = 'coach'
    and exists (
      select 1
      from proof.team_coaches tc
      join proof.team_athletes ta on ta.team_id = tc.team_id
      where tc.coach_id = proof.current_profile_id()
        and tc.is_active
        and ta.athlete_id = target_athlete
        and ta.is_active
    )
    and proof.consent_active(target_athlete, 'coach_team')
$$;

create or replace function proof.object_athlete_id(object_name text)
returns uuid
language sql
immutable
as $$
  select case
    when split_part(object_name, '/', 1) ~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      then split_part(object_name, '/', 1)::uuid
    else null
  end
$$;

revoke all on function proof.current_profile_id() from public;
revoke all on function proof.current_app_role() from public;
revoke all on function proof.consent_active(uuid, text) from public;
revoke all on function proof.is_assigned_coach(uuid) from public;
grant execute on function proof.current_profile_id() to authenticated;
grant execute on function proof.current_app_role() to authenticated;
grant execute on function proof.consent_active(uuid, text) to authenticated;
grant execute on function proof.is_assigned_coach(uuid) to authenticated;
grant execute on function proof.object_athlete_id(text) to authenticated;

alter table proof.profiles enable row level security;
alter table proof.clerk_links enable row level security;
alter table proof.role_grants enable row level security;
alter table proof.reps enable row level security;
alter table storage.objects enable row level security;
alter table proof.report_deliveries enable row level security;
alter table proof.role_grants force row level security;
alter table proof.reps force row level security;
alter table storage.objects force row level security;

grant usage on schema auth, proof, storage to authenticated;
grant execute on all functions in schema auth to authenticated;
grant select on proof.profiles, proof.reps, storage.objects, proof.report_deliveries to authenticated;
grant select, insert, update on proof.role_grants to authenticated;

create policy profiles_self_or_assigned on proof.profiles
for select to authenticated
using (
  id = proof.current_profile_id()
  or proof.is_assigned_coach(id)
);

create policy reps_owner_or_assigned on proof.reps
for select to authenticated
using (
  athlete_id = proof.current_profile_id()
  or proof.is_assigned_coach(athlete_id)
);

create policy storage_owner_or_assigned on storage.objects
for select to authenticated
using (
  bucket_id = 'rep-videos'
  and (
    proof.object_athlete_id(name) = proof.current_profile_id()
    or proof.is_assigned_coach(proof.object_athlete_id(name))
  )
);

-- End users cannot read or change role grants, even their own.
create policy role_grants_no_client on proof.role_grants
for all to authenticated
using (false)
with check (false);

create or replace function proof.reject_client_role_write()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') then
    raise exception 'role grants are server-owned' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger reject_client_role_write
before insert or update on proof.role_grants
for each row execute function proof.reject_client_role_write();

-- Pairing-code link. Email is not an input and is not a match key.
create or replace function proof.link_vanta_with_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = proof, auth, pg_temp
as $$
declare
  v_sub text := auth.jwt() ->> 'sub';
  v_hash text;
  v_profile uuid;
begin
  if v_sub is null or v_sub !~ '^user_[a-z0-9_]+$' then
    raise exception 'clerk subject required' using errcode = '42501';
  end if;
  if auth.role() is distinct from 'authenticated' then
    raise exception 'postgres role must be authenticated' using errcode = '42501';
  end if;
  v_hash := encode(sha256(convert_to('vanta-link:' || upper(btrim(p_code)), 'utf8')), 'hex');
  select profile_id into v_profile
  from proof.pairing_codes
  where code_hash = v_hash
    and consumed_at is null
    and expires_at > now()
  for update;
  if v_profile is null then
    raise exception 'pairing code rejected' using errcode = '42501';
  end if;
  insert into proof.clerk_links (app, clerk_sub, profile_id, linked_by)
  values ('vanta', v_sub, v_profile, 'pairing_code');
  update proof.pairing_codes set consumed_at = now() where code_hash = v_hash;
  return v_profile;
end;
$$;

revoke all on function proof.link_vanta_with_code(text) from public;
grant execute on function proof.link_vanta_with_code(text) to authenticated;

create or replace function proof.accept_houze_delivery(
  p_athlete uuid,
  p_nonce text,
  p_payload_hash text
)
returns text
language plpgsql
security definer
set search_path = proof, auth, pg_temp
as $$
declare
  v_row proof.report_deliveries%rowtype;
begin
  if proof.current_profile_id() is distinct from p_athlete then
    return 'identity_mismatch';
  end if;
  if not proof.consent_active(p_athlete, 'houze_report') then
    return 'consent_revoked';
  end if;
  select * into v_row
  from proof.report_deliveries
  where nonce = p_nonce
  for update;
  if not found then
    return 'unknown_grant';
  end if;
  if v_row.athlete_id is distinct from p_athlete then
    return 'identity_mismatch';
  end if;
  if v_row.expires_at <= now() then
    return 'expired';
  end if;
  if v_row.consumed_at is not null then
    return 'replay';
  end if;
  if v_row.payload_hash is distinct from p_payload_hash then
    return 'payload_mismatch';
  end if;
  update proof.report_deliveries set consumed_at = now() where id = v_row.id;
  return 'accepted';
end;
$$;

revoke all on function proof.accept_houze_delivery(uuid, text, text) from public;
grant execute on function proof.accept_houze_delivery(uuid, text, text) to authenticated;
