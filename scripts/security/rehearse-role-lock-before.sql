-- Disposable local rehearsal. Synthetic rows only. Do not point this file at production.
-- Run against a database migrated through 20261007200000 and not yet locked.

create schema if not exists rehearsal;

drop table if exists rehearsal.results;
create table rehearsal.results (
  phase text not null,
  check_name text not null,
  outcome text not null,
  detail text
);

-- auth.jwt() is installed by GoTrue on a hosted project. The rehearsal container
-- receives that same function out of band before this file runs. Do not add it
-- to the production migration.

create or replace function rehearsal.exec_as(p_uid uuid, p_claims jsonb, p_sql text)
returns text
language plpgsql
as $$
declare
  v_text text;
  v_state text;
  v_message text;
begin
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claims', p_claims::text, true);
  begin
    execute 'set local role authenticated';
    execute p_sql into v_text;
    execute 'set local role postgres';
    return coalesce(v_text, 'ok');
  exception
    when others then
      get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
      execute 'set local role postgres';
      return v_state || ':' || left(v_message, 160);
  end;
end;
$$;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111101', 'rehearsal-athlete@example.com', '{"role":"athlete"}', '{}', now(), now()),
  ('22222222-2222-4222-8222-222222222202', 'rehearsal-coach@example.com', '{"role":"coach"}', '{}', now(), now()),
  ('33333333-3333-4333-8333-333333333303', 'rehearsal-admin@example.com', '{"role":"admin"}', '{}', now(), now()),
  ('44444444-4444-4444-8444-444444444404', 'rehearsal-mismatch-1@example.com', '{}', '{"role":"athlete"}', now(), now()),
  ('55555555-5555-4555-8555-555555555505', 'rehearsal-mismatch-2@example.com', '{}', '{"role":"coach"}', now(), now()),
  ('66666666-6666-4666-8666-666666666606', 'rehearsal-mismatch-3@example.com', '{"role":"owner"}', '{"role":"admin"}', now(), now()),
  ('77777777-7777-4777-8777-777777777707', 'rehearsal-mismatch-4@example.com', '{}', '{"role":"athlete"}', now(), now()),
  ('88888888-8888-4888-8888-888888888808', 'rehearsal-attacker@example.com', '{"role":"athlete"}', '{"role":"admin"}', now(), now()),
  ('99999999-9999-4999-8999-999999999909', 'rehearsal-unauth-coach@example.com', '{"role":"coach"}', '{}', now(), now()),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0a', 'rehearsal-enroll@example.com', '{}', '{}', now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb0b', 'rehearsal-late@example.com', '{"role":"coach"}', '{}', now(), now());

insert into public.profiles (id, role, email, full_name)
values
  ('11111111-1111-4111-8111-111111111101', 'athlete', 'rehearsal-athlete@example.com', 'Synthetic Athlete'),
  ('22222222-2222-4222-8222-222222222202', 'coach', 'rehearsal-coach@example.com', 'Synthetic Coach'),
  ('33333333-3333-4333-8333-333333333303', 'admin', 'rehearsal-admin@example.com', 'Synthetic Admin'),
  ('44444444-4444-4444-8444-444444444404', 'athlete', 'rehearsal-mismatch-1@example.com', 'Mismatch One'),
  ('55555555-5555-4555-8555-555555555505', 'coach', 'rehearsal-mismatch-2@example.com', 'Mismatch Two'),
  ('66666666-6666-4666-8666-666666666606', 'admin', 'rehearsal-mismatch-3@example.com', 'Mismatch Three'),
  ('77777777-7777-4777-8777-777777777707', 'athlete', 'rehearsal-mismatch-4@example.com', 'Mismatch Four'),
  ('88888888-8888-4888-8888-888888888808', 'athlete', 'rehearsal-attacker@example.com', 'Synthetic Attacker'),
  ('99999999-9999-4999-8999-999999999909', 'coach', 'rehearsal-unauth-coach@example.com', 'Unauthorized Coach'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb0b', 'coach', 'rehearsal-late@example.com', 'Late Coach');

insert into public.athlete_profiles (id, display_name)
values
  ('11111111-1111-4111-8111-111111111101', 'Synthetic Athlete'),
  ('44444444-4444-4444-8444-444444444404', 'Mismatch One'),
  ('77777777-7777-4777-8777-777777777707', 'Mismatch Four'),
  ('88888888-8888-4888-8888-888888888808', 'Synthetic Attacker');

insert into public.coach_profiles (id)
values
  ('22222222-2222-4222-8222-222222222202'),
  ('55555555-5555-4555-8555-555555555505'),
  ('99999999-9999-4999-8999-999999999909'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb0b');

insert into public.teams (id, name, slug, sport, owner_coach_id)
values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccc0c', 'Synthetic North', 'rehearsal-north', 'General', '22222222-2222-4222-8222-222222222202'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddd0d', 'Synthetic South', 'rehearsal-south', 'General', '22222222-2222-4222-8222-222222222202');

insert into public.team_coaches (team_id, coach_id, role, is_active, metadata)
values (
  'cccccccc-cccc-4ccc-8ccc-cccccccccc0c',
  '22222222-2222-4222-8222-222222222202',
  'head',
  true,
  '{"source":"rehearsal_authorized"}'::jsonb
);

insert into public.team_athletes (team_id, athlete_id, is_active, metadata)
values (
  'dddddddd-dddd-4ddd-8ddd-dddddddddd0d',
  '11111111-1111-4111-8111-111111111101',
  true,
  '{"source":"rehearsal_roster"}'::jsonb
);

insert into storage.objects (bucket_id, name)
values (
  'rep-videos',
  '11111111-1111-4111-8111-111111111101/eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0e/ffffffff-ffff-4fff-8fff-ffffffffff0f/clip.mp4'
);

grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;

insert into public.enrollment_invitations (
  email, role, invited_by, team_id, token_hash, status, expires_at
)
values (
  'rehearsal-enroll@example.com',
  'coach',
  '22222222-2222-4222-8222-222222222202',
  null,
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  'pending',
  now() + interval '2 days'
);

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'clerk schema absent',
  case when to_regnamespace('vanta_identity') is null then 'pass' else 'fail' end, null
union all
select 'before', 'self-insert policy present',
  case when exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'team_coaches'
      and policyname = 'team_coaches_insert_team_coach'
  ) then 'pass' else 'fail' end, null
union all
select 'before', 'role function reads profiles',
  case when pg_get_functiondef('public.current_user_role()'::regprocedure) ilike '%from public.profiles%'
    then 'pass' else 'fail' end, null;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'trusted athlete role',
  case when detail = 'athlete' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '11111111-1111-4111-8111-111111111101',
    '{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb,
    'select public.current_user_role()::text'
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'trusted coach role',
  case when detail = 'coach' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '22222222-2222-4222-8222-222222222202',
    '{"sub":"22222222-2222-4222-8222-222222222202","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb,
    'select public.current_user_role()::text'
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'trusted admin role',
  case when detail = 'admin' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '33333333-3333-4333-8333-333333333303',
    '{"sub":"33333333-3333-4333-8333-333333333303","role":"authenticated","app_metadata":{"role":"admin"}}'::jsonb,
    'select public.current_user_role()::text'
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'missing trusted role still uses profile',
  case when detail = 'athlete' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '44444444-4444-4444-8444-444444444404',
    '{"sub":"44444444-4444-4444-8444-444444444404","role":"authenticated","user_metadata":{"role":"admin"}}'::jsonb,
    'select public.current_user_role()::text'
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'user metadata coach still uses profile',
  case when detail = 'coach' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '55555555-5555-4555-8555-555555555505',
    '{"sub":"55555555-5555-4555-8555-555555555505","role":"authenticated","user_metadata":{"role":"admin"}}'::jsonb,
    'select public.current_user_role()::text'
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'unknown app role still uses profile',
  case when detail = 'admin' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '66666666-6666-4666-8666-666666666606',
    '{"sub":"66666666-6666-4666-8666-666666666606","role":"authenticated","app_metadata":{"role":"owner"},"user_metadata":{"role":"athlete"}}'::jsonb,
    'select public.current_user_role()::text'
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'fourth mismatch still uses profile',
  case when detail = 'athlete' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '77777777-7777-4777-8777-777777777707',
    '{"sub":"77777777-7777-4777-8777-777777777707","role":"authenticated","user_metadata":{"role":"coach"}}'::jsonb,
    'select public.current_user_role()::text'
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'attacker promotes own profile to coach',
  case when detail = 'ok' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '88888888-8888-4888-8888-888888888808',
    '{"sub":"88888888-8888-4888-8888-888888888808","role":"authenticated","app_metadata":{"role":"athlete"},"user_metadata":{"role":"admin"}}'::jsonb,
    $sql$update public.profiles set role = 'coach' where id = auth.uid() returning 'ok'$sql$
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'promoted attacker creates a coach profile',
  case when detail = 'ok' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '88888888-8888-4888-8888-888888888808',
    '{"sub":"88888888-8888-4888-8888-888888888808","role":"authenticated","app_metadata":{"role":"athlete"},"user_metadata":{"role":"admin"}}'::jsonb,
    $sql$insert into public.coach_profiles (id) values (auth.uid()) returning 'ok'$sql$
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'promoted attacker joins a team they do not coach',
  case when detail = 'ok' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '88888888-8888-4888-8888-888888888808',
    '{"sub":"88888888-8888-4888-8888-888888888808","role":"authenticated","app_metadata":{"role":"athlete"},"user_metadata":{"role":"admin"}}'::jsonb,
    $sql$insert into public.team_coaches (team_id, coach_id, role, is_active)
      values ('dddddddd-dddd-4ddd-8ddd-dddddddddd0d', auth.uid(), 'head', true)
      returning 'ok'$sql$
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'coach without a membership self-inserts',
  case when detail = 'ok' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '99999999-9999-4999-8999-999999999909',
    '{"sub":"99999999-9999-4999-8999-999999999909","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb,
    $sql$insert into public.team_coaches (team_id, coach_id, role, is_active)
      values ('cccccccc-cccc-4ccc-8ccc-cccccccccc0c', auth.uid(), 'assistant', true)
      returning 'ok'$sql$
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'escalated attacker reads the athlete video',
  case when detail = '1' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '88888888-8888-4888-8888-888888888808',
    '{"sub":"88888888-8888-4888-8888-888888888808","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb,
    $sql$select count(*)::text from storage.objects
      where bucket_id = 'rep-videos'
        and name = '11111111-1111-4111-8111-111111111101/eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0e/ffffffff-ffff-4fff-8fff-ffffffffff0f/clip.mp4'$sql$
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'before', 'owning athlete reads the same video',
  case when detail = '1' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '11111111-1111-4111-8111-111111111101',
    '{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb,
    $sql$select count(*)::text from storage.objects
      where bucket_id = 'rep-videos'
        and name = '11111111-1111-4111-8111-111111111101/eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0e/ffffffff-ffff-4fff-8fff-ffffffffff0f/clip.mp4'$sql$
  ) as detail
) s;
