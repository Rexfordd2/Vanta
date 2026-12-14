-- Post-lock checks for the disposable rehearsal. Synthetic rows only.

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
    return coalesce(v_text, 'null');
  exception
    when others then
      get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
      execute 'set local role postgres';
      return v_state || ':' || left(v_message, 160);
  end;
end;
$$;

insert into public.team_coaches (team_id, coach_id, role, is_active, metadata)
values (
  'dddddddd-dddd-4ddd-8ddd-dddddddddd0d',
  '22222222-2222-4222-8222-222222222202',
  'head',
  true,
  '{"source":"rehearsal_authorized"}'::jsonb
);

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'clerk schema still absent',
  case when to_regnamespace('vanta_identity') is null then 'pass' else 'fail' end, null
union all
select 'after', 'self-insert policy removed',
  case when not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'team_coaches'
      and policyname = 'team_coaches_insert_team_coach'
  ) then 'pass' else 'fail' end, null
union all
select 'after', 'role function ignores profiles',
  case when pg_get_functiondef('public.current_user_role()'::regprocedure) ilike '%app_metadata%'
    and pg_get_functiondef('public.current_user_role()'::regprocedure) not ilike '%from public.profiles%'
    then 'pass' else 'fail' end, null
union all
select 'after', 'role trigger present',
  case when to_regclass('public.profiles') is not null and exists (
    select 1 from pg_trigger where tgname = 'protect_profile_role' and not tgisinternal
  ) then 'pass' else 'fail' end, null
union all
select 'after', 'membership trigger present',
  case when exists (
    select 1 from pg_trigger where tgname = 'prevent_team_coaches_membership_mutation' and not tgisinternal
  ) then 'pass' else 'fail' end, null;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'trusted athlete role',
  case when detail = 'athlete' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('11111111-1111-4111-8111-111111111101', '{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb, 'select public.current_user_role()::text') as detail) s
union all
select 'after', 'trusted coach role',
  case when detail = 'coach' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('22222222-2222-4222-8222-222222222202', '{"sub":"22222222-2222-4222-8222-222222222202","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb, 'select public.current_user_role()::text') as detail) s
union all
select 'after', 'trusted admin role',
  case when detail = 'admin' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('33333333-3333-4333-8333-333333333303', '{"sub":"33333333-3333-4333-8333-333333333303","role":"authenticated","app_metadata":{"role":"admin"}}'::jsonb, 'select public.current_user_role()::text') as detail) s
union all
select 'after', 'mismatch one loses profile role',
  case when detail = 'null' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('44444444-4444-4444-8444-444444444404', '{"sub":"44444444-4444-4444-8444-444444444404","role":"authenticated","user_metadata":{"role":"admin"}}'::jsonb, 'select public.current_user_role()::text') as detail) s
union all
select 'after', 'mismatch two loses profile role',
  case when detail = 'null' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('55555555-5555-4555-8555-555555555505', '{"sub":"55555555-5555-4555-8555-555555555505","role":"authenticated","user_metadata":{"role":"admin"}}'::jsonb, 'select public.current_user_role()::text') as detail) s
union all
select 'after', 'mismatch three loses unknown app role',
  case when detail = 'null' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('66666666-6666-4666-8666-666666666606', '{"sub":"66666666-6666-4666-8666-666666666606","role":"authenticated","app_metadata":{"role":"owner"},"user_metadata":{"role":"athlete"}}'::jsonb, 'select public.current_user_role()::text') as detail) s
union all
select 'after', 'mismatch four loses profile role',
  case when detail = 'null' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('77777777-7777-4777-8777-777777777707', '{"sub":"77777777-7777-4777-8777-777777777707","role":"authenticated","user_metadata":{"role":"coach"}}'::jsonb, 'select public.current_user_role()::text') as detail) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'mismatch cannot acquire a coach role',
  case when detail like '42501:%' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('44444444-4444-4444-8444-444444444404', '{"sub":"44444444-4444-4444-8444-444444444404","role":"authenticated","user_metadata":{"role":"coach"}}'::jsonb, $sql$update public.profiles set role = 'coach' where id = auth.uid() returning 'ok'$sql$) as detail) s
union all
select 'after', 'mismatch cannot insert a membership',
  case when detail like '42501:%' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('55555555-5555-4555-8555-555555555505', '{"sub":"55555555-5555-4555-8555-555555555505","role":"authenticated","user_metadata":{"role":"coach"}}'::jsonb, $sql$insert into public.team_coaches (team_id, coach_id, role, is_active) values ('dddddddd-dddd-4ddd-8ddd-dddddddddd0d', auth.uid(), 'head', true) returning 'ok'$sql$) as detail) s
union all
select 'after', 'trusted athlete keeps name edit',
  case when detail = 'ok' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('11111111-1111-4111-8111-111111111101', '{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb, $sql$update public.profiles set full_name = 'Synthetic Athlete Updated' where id = auth.uid() returning 'ok'$sql$) as detail) s
union all
select 'after', 'trusted athlete cannot change role',
  case when detail like '42501:%' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('11111111-1111-4111-8111-111111111101', '{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb, $sql$update public.profiles set role = 'coach' where id = auth.uid() returning 'ok'$sql$) as detail) s
union all
select 'after', 'late coach cannot self-insert',
  case when detail like '42501:%' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb0b', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb0b","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb, $sql$insert into public.team_coaches (team_id, coach_id, role, is_active) values ('dddddddd-dddd-4ddd-8ddd-dddddddddd0d', auth.uid(), 'assistant', true) returning 'ok'$sql$) as detail) s
union all
select 'after', 'authorized coach can edit membership metadata',
  case when detail = 'ok' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('22222222-2222-4222-8222-222222222202', '{"sub":"22222222-2222-4222-8222-222222222202","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb, $sql$update public.team_coaches set metadata = metadata || '{"note":"kept"}'::jsonb where coach_id = auth.uid() and team_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccc0c' returning 'ok'$sql$) as detail) s
union all
select 'after', 'authorized coach cannot deactivate membership',
  case when detail like '42501:%' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('22222222-2222-4222-8222-222222222202', '{"sub":"22222222-2222-4222-8222-222222222202","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb, $sql$update public.team_coaches set is_active = false where coach_id = auth.uid() and team_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccc0c' returning 'ok'$sql$) as detail) s
union all
select 'after', 'owner still reads the video',
  case when detail = '1' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('11111111-1111-4111-8111-111111111101', '{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb, $sql$select count(*)::text from storage.objects where bucket_id = 'rep-videos' and name = '11111111-1111-4111-8111-111111111101/eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0e/ffffffff-ffff-4fff-8fff-ffffffffff0f/clip.mp4'$sql$) as detail) s
union all
select 'after', 'assigned coach reads the video',
  case when detail = '1' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('22222222-2222-4222-8222-222222222202', '{"sub":"22222222-2222-4222-8222-222222222202","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb, $sql$select count(*)::text from storage.objects where bucket_id = 'rep-videos' and name = '11111111-1111-4111-8111-111111111101/eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0e/ffffffff-ffff-4fff-8fff-ffffffffff0f/clip.mp4'$sql$) as detail) s
union all
select 'after', 'administrator is not a storage reader',
  case when detail = '0' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('33333333-3333-4333-8333-333333333303', '{"sub":"33333333-3333-4333-8333-333333333303","role":"authenticated","app_metadata":{"role":"admin"}}'::jsonb, $sql$select count(*)::text from storage.objects where bucket_id = 'rep-videos' and name = '11111111-1111-4111-8111-111111111101/eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0e/ffffffff-ffff-4fff-8fff-ffffffffff0f/clip.mp4'$sql$) as detail) s
union all
select 'after', 'historical self-insert still reads the video',
  case when detail = '1' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('88888888-8888-4888-8888-888888888808', '{"sub":"88888888-8888-4888-8888-888888888808","role":"authenticated","app_metadata":{"role":"athlete"}}'::jsonb, $sql$select count(*)::text from storage.objects where bucket_id = 'rep-videos' and name = '11111111-1111-4111-8111-111111111101/eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0e/ffffffff-ffff-4fff-8fff-ffffffffff0f/clip.mp4'$sql$) as detail) s
;

with updated as (
  update public.profiles
  set role = 'coach'
  where id = '44444444-4444-4444-8444-444444444404'
  returning role
)
insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'server can still set the initial role',
  case when role::text = 'coach' then 'pass' else 'fail' end,
  role::text
from updated;

update public.profiles set role = 'athlete' where id = '44444444-4444-4444-8444-444444444404';

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'enrollment finalizes a coach',
  case when detail = 'completed' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0a', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0a","role":"authenticated"}'::jsonb, $sql$select public.finalize_enrollment_invitation_acceptance('Synthetic Enrollee')$sql$) as detail) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'enrollment replay is already completed',
  case when detail = 'already_completed' then 'pass' else 'fail' end, detail
from (select rehearsal.exec_as('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0a', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0a","role":"authenticated"}'::jsonb, $sql$select public.finalize_enrollment_invitation_acceptance('Synthetic Enrollee')$sql$) as detail) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'enrollment wrote a sourced membership',
  case when count(*) = 1 then 'pass' else 'fail' end,
  count(*)::text
from public.team_coaches
where coach_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0a'
  and metadata->>'source' = 'default_team_bootstrap';

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'after', 'unsourced memberships remain',
  case when count(*) = 2 then 'pass' else 'fail' end,
  count(*)::text
from public.team_coaches
where coalesce(metadata->>'source', '') = '';
