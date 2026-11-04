-- Synthetic authorization canary. Uses a made-up user id that has no Auth
-- user, profile, or membership, and always ends in ROLLBACK. Every denied
-- write must fail with 42501 before any row is stored. Any other outcome
-- stops the script.
\set ON_ERROR_STOP on
\pset footer off

begin;
set local statement_timeout = '30s';

select id as canary_team from public.teams order by id limit 1 \gset
select set_config('vanta.canary_team', :'canary_team', true) is not null as canary_team_selected;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000ca11', true) is not null as claims_set;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000ca11","role":"authenticated","app_metadata":{"role":"coach"}}',
  true) is not null as claims_set;

do $$
begin
  if public.current_user_role() is distinct from 'coach' then
    raise exception 'CANARY FAIL: trusted app_metadata coach did not resolve coach';
  end if;
  raise notice 'CANARY PASS: trusted app_metadata coach resolves coach';
end
$$;

do $$
begin
  insert into public.team_coaches (team_id, coach_id)
  values (current_setting('vanta.canary_team')::uuid, '00000000-0000-4000-8000-00000000ca11');
  raise exception 'CANARY FAIL: membership self-insert was allowed';
exception
  when insufficient_privilege then
    raise notice 'CANARY PASS: membership self-insert denied: %', sqlerrm;
end
$$;

do $$
begin
  insert into public.profiles (id, role)
  values ('00000000-0000-4000-8000-00000000ca11', 'coach');
  raise exception 'CANARY FAIL: profile role insert was allowed';
exception
  when insufficient_privilege then
    raise notice 'CANARY PASS: profile role insert denied: %', sqlerrm;
end
$$;

do $$
begin
  perform public.consume_enrollment_invitation(
    '00000000-0000-4000-8000-00000000ca12', '00000000-0000-4000-8000-00000000ca11', 'canary@example.invalid');
  raise exception 'CANARY FAIL: authenticated consume was allowed';
exception
  when insufficient_privilege then
    raise notice 'CANARY PASS: authenticated consume denied: %', sqlerrm;
end
$$;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000ca11","role":"authenticated","user_metadata":{"role":"admin"}}',
  true) is not null as claims_set;

do $$
begin
  if public.current_user_role() is not null then
    raise exception 'CANARY FAIL: user_metadata role was trusted';
  end if;
  raise notice 'CANARY PASS: user_metadata-only admin resolves null';
end
$$;

reset role;
set local role anon;

do $$
begin
  perform public.consume_enrollment_invitation(
    '00000000-0000-4000-8000-00000000ca12', '00000000-0000-4000-8000-00000000ca11', 'canary@example.invalid');
  raise exception 'CANARY FAIL: anon consume was allowed';
exception
  when insufficient_privilege then
    raise notice 'CANARY PASS: anon consume denied: %', sqlerrm;
end
$$;

reset role;
rollback;

select 'CANARY COMPLETE, ROLLED BACK' as result;
