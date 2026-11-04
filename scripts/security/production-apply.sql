-- Applies exactly the three approved role-lock files in one transaction.
-- Run only through run-production-sql.ps1 after a fully PASS preflight and
-- founder GO. Any guard or verification failure aborts the whole
-- transaction, so production keeps its prior state. Do not edit the three
-- included files and do not run supabase db push.
\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

create temp table release_baseline on commit drop as
select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from auth.identities) as auth_identities,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.teams) as teams,
  (select count(*) from public.team_coaches) as memberships,
  (select count(*) from public.team_coaches where is_active) as active_memberships,
  (select count(*) from public.enrollment_invitations) as invitations;

do $guard$
declare
  v_head text;
begin
  select max(version) into v_head from supabase_migrations.schema_migrations;
  if v_head is distinct from '20261007200000' then
    raise exception 'STOP: migration head is %, expected 20261007200000', v_head;
  end if;
  if exists (
    select 1 from supabase_migrations.schema_migrations
    where version in ('20261102194500', '20261104173739', '20261104173740',
                      '20261102220958', '20261103095000')
  ) then
    raise exception 'STOP: a release or Clerk migration version is already recorded';
  end if;
  if to_regnamespace('vanta_identity') is not null then
    raise exception 'STOP: vanta_identity exists';
  end if;
  if to_regprocedure('auth.jwt()') is null then
    raise exception 'STOP: auth.jwt() is missing';
  end if;
  if to_regprocedure('public.consume_enrollment_invitation(uuid, uuid, text)') is null then
    raise exception 'STOP: consume_enrollment_invitation signature changed';
  end if;
  if exists (
    select 1 from pg_trigger
    where not tgisinternal
      and tgname in ('protect_profile_role', 'prevent_team_coaches_membership_mutation', 'protect_team_owner')
  ) then
    raise exception 'STOP: a lock trigger already exists';
  end if;
  if not exists (
    select 1 from pg_policy
    where polrelid = 'public.team_coaches'::regclass
      and polname = 'team_coaches_insert_team_coach'
  ) then
    raise exception 'STOP: team_coaches_insert_team_coach is already absent';
  end if;
  raise notice 'GUARD PASS';
end
$guard$;

\ir ../../supabase/migrations/20261102194500_lock_profile_role_and_team_membership.sql
\ir ../../supabase/migrations/20261104173739_revoke_browser_consume_enrollment_invitation.sql
\ir ../../supabase/migrations/20261104173740_protect_team_owner_coach_id.sql

insert into supabase_migrations.schema_migrations (version, name)
values
  ('20261102194500', 'lock_profile_role_and_team_membership'),
  ('20261104173739', 'revoke_browser_consume_enrollment_invitation'),
  ('20261104173740', 'protect_team_owner_coach_id');

do $verify$
declare
  v_def text;
  v_before release_baseline%rowtype;
begin
  v_def := pg_get_functiondef('public.current_user_role()'::regprocedure);
  if v_def not like '%app_metadata%' or v_def ~* '(public\.)?profiles' then
    raise exception 'VERIFY FAIL: current_user_role() does not read app_metadata only';
  end if;

  if (select count(*) from pg_trigger
      where not tgisinternal and tgenabled = 'O'
        and ((tgname = 'protect_profile_role' and tgrelid = 'public.profiles'::regclass)
          or (tgname = 'prevent_team_coaches_membership_mutation' and tgrelid = 'public.team_coaches'::regclass)
          or (tgname = 'protect_team_owner' and tgrelid = 'public.teams'::regclass))) <> 3 then
    raise exception 'VERIFY FAIL: lock triggers missing or disabled';
  end if;

  if exists (select 1 from pg_policy
             where polrelid = 'public.team_coaches'::regclass
               and polname = 'team_coaches_insert_team_coach') then
    raise exception 'VERIFY FAIL: team_coaches_insert_team_coach still present';
  end if;

  if has_function_privilege('anon', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute')
     or not has_function_privilege('service_role', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute') then
    raise exception 'VERIFY FAIL: consume_enrollment_invitation grants';
  end if;

  if not has_function_privilege('authenticated', 'public.finalize_enrollment_invitation_acceptance(text)', 'execute') then
    raise exception 'VERIFY FAIL: finalize is no longer executable by authenticated';
  end if;

  if to_regnamespace('vanta_identity') is not null then
    raise exception 'VERIFY FAIL: vanta_identity exists';
  end if;

  if exists (select 1 from pg_class
             where oid in ('public.profiles'::regclass, 'public.teams'::regclass,
                           'public.team_coaches'::regclass, 'public.enrollment_invitations'::regclass)
               and not relrowsecurity) then
    raise exception 'VERIFY FAIL: RLS disabled on a key table';
  end if;

  select * into v_before from release_baseline;
  if v_before.auth_users <> (select count(*) from auth.users)
     or v_before.auth_identities <> (select count(*) from auth.identities)
     or v_before.profiles <> (select count(*) from public.profiles)
     or v_before.teams <> (select count(*) from public.teams)
     or v_before.memberships <> (select count(*) from public.team_coaches)
     or v_before.active_memberships <> (select count(*) from public.team_coaches where is_active)
     or v_before.invitations <> (select count(*) from public.enrollment_invitations) then
    raise exception 'VERIFY FAIL: row counts changed inside the release transaction';
  end if;

  if (select count(*) from supabase_migrations.schema_migrations
      where version in ('20261102194500', '20261104173739', '20261104173740')) <> 3 then
    raise exception 'VERIFY FAIL: migration history not recorded';
  end if;

  raise notice 'VERIFY PASS';
end
$verify$;

commit;

select 'APPLY COMMITTED' as result;
