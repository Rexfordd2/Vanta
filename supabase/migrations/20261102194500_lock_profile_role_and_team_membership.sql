-- Forward-only lock for profile roles and coach membership.
-- Do not edit historical migrations. Do not apply this file to production
-- without explicit founder authorization.
--
-- Confirmed gap left by 20260406120000_vanta_initial_schema.sql:
--   profiles_insert_self / profiles_update_self allow id = auth.uid() with no
--   column restriction, and current_user_role() reads profiles.role.
--   team_coaches_insert_team_coach also allows
--     coach_id = auth.uid() AND current_user_role() = 'coach'
--   with no existing membership on that team.
-- No later migration revoked those writes or replaced current_user_role().
-- An authenticated client can therefore set profiles.role to coach and insert
-- a team_coaches row for a team they do not coach. Storage and roster helpers
-- then treat that membership as real.
--
-- Trusted writers remain:
--   service_role (Auth admin / server clients)
--   security definer enrollment (finalize_enrollment_invitation_acceptance),
--   which runs as the function owner rather than anon/authenticated
-- Ordinary profile edits that keep role unchanged still succeed.

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.jwt() -> 'app_metadata' ->> 'role' in ('athlete', 'coach', 'admin')
      then (auth.jwt() -> 'app_metadata' ->> 'role')::public.user_role
    else null
  end
$$;

comment on function public.current_user_role() is
  'Trusted application role from JWT app_metadata.role only. Accepts athlete, coach, or admin. Missing, unknown, forged, or user_metadata-only claims return null. profiles.role is not consulted.';

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_existing public.user_role;
  -- Unqualified current_user. pg_catalog.current_user parses as a column and
  -- fails every write, including service-role enrollment.
  v_end_user boolean := current_user in ('anon', 'authenticated', 'authenticator');
begin
  if not v_end_user then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      raise exception 'profile role is immutable for this session'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- Upsert of an existing row still runs BEFORE INSERT. Allow it only when
  -- the submitted role matches the stored role. A new row, or a role change
  -- disguised as an insert, is denied.
  select p.role
  into v_existing
  from public.profiles p
  where p.id = new.id;

  if found and v_existing is not distinct from new.role then
    return new;
  end if;

  raise exception 'profile role writes are server-owned'
    using errcode = '42501';
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
before insert or update on public.profiles
for each row
execute function public.protect_profile_role();

comment on function public.protect_profile_role() is
  'End-user sessions cannot insert a profile role or change profiles.role. Unchanged-role profile edits remain allowed. service_role and security-definer owners bypass this check.';

revoke all on function public.protect_profile_role() from public, anon, authenticated;

-- Client self-attach to an arbitrary team is removed. Invitation acceptance
-- and ensureDefaultCoachTeam write membership with service_role or as the
-- security definer owner, both of which bypass RLS.
drop policy if exists "team_coaches_insert_team_coach" on public.team_coaches;

comment on table public.team_coaches is
  'Coach membership. Authenticated clients cannot INSERT. team_id, coach_id, role, and is_active are immutable for end-user sessions.';

create or replace function public.prevent_team_coaches_membership_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  -- Unqualified current_user. pg_catalog.current_user parses as a column and
  -- fails every write, including service-role enrollment.
  v_end_user boolean := current_user in ('anon', 'authenticated', 'authenticator');
begin
  if not v_end_user then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'team_coaches membership writes are server-owned'
      using errcode = '42501';
  end if;

  if new.team_id is distinct from old.team_id
     or new.coach_id is distinct from old.coach_id
     or new.role is distinct from old.role
     or new.is_active is distinct from old.is_active then
    raise exception 'team_coaches membership fields are immutable'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_team_coaches_membership_mutation
  on public.team_coaches;
create trigger prevent_team_coaches_membership_mutation
before insert or update on public.team_coaches
for each row
execute function public.prevent_team_coaches_membership_mutation();

comment on function public.prevent_team_coaches_membership_mutation() is
  'Blocks end-user INSERT and changes to team_id, coach_id, role, or is_active. Metadata-only updates by an existing team coach remain allowed.';

revoke all on function public.prevent_team_coaches_membership_mutation() from public, anon, authenticated;
