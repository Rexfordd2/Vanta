-- Read-only preflight for the role-lock release. Prints aggregates only.
-- Every row must read PASS before production-apply.sql is run.
\set ON_ERROR_STOP on
\pset footer off

begin transaction read only;

with facts as (
  select
    (select max(version) from supabase_migrations.schema_migrations) as head,
    (select count(*) from supabase_migrations.schema_migrations
      where version in ('20261102194500', '20261104173739', '20261104173740')) as release_versions,
    (select count(*) from supabase_migrations.schema_migrations
      where version in ('20261102220958', '20261103095000')) as clerk_versions,
    to_regprocedure('auth.jwt()') is not null as auth_jwt,
    (select count(*) from pg_trigger
      where not tgisinternal
        and tgname in ('protect_profile_role', 'prevent_team_coaches_membership_mutation', 'protect_team_owner')) as lock_triggers,
    (select count(*) from pg_policy
      where polrelid = 'public.team_coaches'::regclass
        and polname = 'team_coaches_insert_team_coach') as insert_policy,
    has_function_privilege('anon', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute') as anon_consume,
    has_function_privilege('authenticated', 'public.consume_enrollment_invitation(uuid, uuid, text)', 'execute') as auth_consume,
    has_function_privilege('authenticated', 'public.finalize_enrollment_invitation_acceptance(text)', 'execute') as auth_finalize,
    to_regnamespace('vanta_identity') is not null as vanta_identity,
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
      where coalesce(u.raw_app_meta_data ->> 'role', '') not in ('athlete', 'coach', 'admin')) as untrusted_profiles,
    (select count(*) from public.profiles p
      join auth.users u on u.id = p.id
      join public.team_coaches tc on tc.coach_id = p.id and tc.is_active
      where coalesce(u.raw_app_meta_data ->> 'role', '') not in ('athlete', 'coach', 'admin')) as untrusted_with_membership
)
select check_name, value, expected,
       case when value = expected then 'PASS' else 'FAIL' end as status
from facts,
lateral (values
  ('migration_head', coalesce(head, 'none'), '20261007200000'),
  ('release_versions_recorded', release_versions::text, '0'),
  ('clerk_versions_recorded', clerk_versions::text, '0'),
  ('auth_jwt_present', auth_jwt::text, 'true'),
  ('lock_triggers_present', lock_triggers::text, '0'),
  ('team_coaches_insert_policy_present', insert_policy::text, '1'),
  ('anon_can_execute_consume', anon_consume::text, 'true'),
  ('authenticated_can_execute_consume', auth_consume::text, 'true'),
  ('authenticated_can_execute_finalize', auth_finalize::text, 'true'),
  ('vanta_identity_present', vanta_identity::text, 'false'),
  ('auth_users', auth_users::text, '126'),
  ('auth_identities', auth_identities::text, '126'),
  ('profiles', profiles::text, '92'),
  ('teams', teams::text, '14'),
  ('team_coaches', memberships::text, '14'),
  ('team_coaches_active', active_memberships::text, '14'),
  ('enrollment_invitations', invitations::text, '6'),
  ('active_memberships_not_team_owner', memberships_not_owner::text, '0'),
  ('profiles_without_trusted_role', untrusted_profiles::text, '4'),
  ('untrusted_profiles_with_active_membership', untrusted_with_membership::text, '0')
) as c(check_name, value, expected);

rollback;
