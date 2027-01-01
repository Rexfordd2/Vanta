-- Read-only post-release catalog, RLS, and count check. Aggregates only.
\set ON_ERROR_STOP on
\pset footer off

begin transaction read only;

with facts as (
  select
    pg_get_functiondef('public.current_user_role()'::regprocedure) as role_def,
    (select count(*) from supabase_migrations.schema_migrations
      where version in ('20261102194500', '20261104173739', '20261104173740')) as release_versions,
    (select count(*) from supabase_migrations.schema_migrations
      where version in ('20261102220958', '20261103095000')) as clerk_versions,
    (select count(*) from pg_trigger
      where not tgisinternal and tgenabled = 'O'
        and ((tgname = 'protect_profile_role' and tgrelid = 'public.profiles'::regclass)
          or (tgname = 'prevent_team_coaches_membership_mutation' and tgrelid = 'public.team_coaches'::regclass)
          or (tgname = 'protect_team_owner' and tgrelid = 'public.teams'::regclass))) as lock_triggers,
    (select count(*) from pg_policy
      where polrelid = 'public.team_coaches'::regclass
        and polname = 'team_coaches_insert_team_coach') as insert_policy,
    has_function_privilege('anon', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute') as anon_consume,
    has_function_privilege('authenticated', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute') as auth_consume,
    has_function_privilege('service_role', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute') as service_consume,
    has_function_privilege('authenticated', 'public.finalize_enrollment_invitation_acceptance(text)', 'execute') as auth_finalize,
    to_regnamespace('vanta_identity') is not null as vanta_identity,
    (select count(*) from pg_class
      where oid in ('public.profiles'::regclass, 'public.teams'::regclass,
                    'public.team_coaches'::regclass, 'public.enrollment_invitations'::regclass)
        and relrowsecurity) as key_tables_rls,
    (select count(*) from auth.users) as auth_users,
    (select count(*) from auth.identities) as auth_identities,
    (select count(*) from public.profiles) as profiles,
    (select count(*) from public.teams) as teams,
    (select count(*) from public.team_coaches) as memberships,
    (select count(*) from public.team_coaches where is_active) as active_memberships,
    (select count(*) from public.enrollment_invitations) as invitations,
    (select count(*) from public.team_coaches tc
      join public.teams t on t.id = tc.team_id
      where tc.is_active and t.owner_coach_id is distinct from tc.coach_id) as memberships_not_owner,
    (select count(*) from public.profiles p
      join auth.users u on u.id = p.id
      where coalesce(u.raw_app_meta_data ->> 'role', '') not in ('athlete', 'coach', 'admin')) as untrusted_profiles
)
select check_name, value, expected,
       case when value = expected then 'PASS' else 'FAIL' end as status
from facts,
lateral (values
  ('current_user_role_reads_app_metadata', (role_def like '%app_metadata%')::text, 'true'),
  ('current_user_role_reads_profiles', (role_def ~* '(public\.)?profiles')::text, 'false'),
  ('release_versions_recorded', release_versions::text, '3'),
  ('clerk_versions_recorded', clerk_versions::text, '0'),
  ('lock_triggers_enabled', lock_triggers::text, '3'),
  ('team_coaches_insert_policy_present', insert_policy::text, '0'),
  ('anon_can_execute_consume', anon_consume::text, 'false'),
  ('authenticated_can_execute_consume', auth_consume::text, 'false'),
  ('service_role_can_execute_consume', service_consume::text, 'true'),
  ('authenticated_can_execute_finalize', auth_finalize::text, 'true'),
  ('vanta_identity_present', vanta_identity::text, 'false'),
  ('key_tables_rls_enabled', key_tables_rls::text, '4'),
  ('auth_users', auth_users::text, '126'),
  ('auth_identities', auth_identities::text, '126'),
  ('profiles', profiles::text, '92'),
  ('teams', teams::text, '14'),
  ('team_coaches', memberships::text, '14'),
  ('team_coaches_active', active_memberships::text, '14'),
  ('enrollment_invitations', invitations::text, '6'),
  ('active_memberships_not_team_owner', memberships_not_owner::text, '0'),
  ('profiles_without_trusted_role', untrusted_profiles::text, '4')
) as c(check_name, value, expected);

rollback;
