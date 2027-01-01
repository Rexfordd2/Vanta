-- Local checks for 20270101210000_server_side_age_lock.sql.
-- Synthetic accounts only. Run on a throwaway database built from
-- local_supabase_shim.sql plus every migration; never against the Vanta project.
-- Every check raises on failure, so the script stops at the first broken rule.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
\pset tuples_only on
\pset format unaligned

-- ─── Helpers ────────────────────────────────────────────────────────────────
create or replace function pg_temp.as_user(p_role text, p_sub uuid, p_sql text)
returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'role', p_role,
      'app_metadata', json_build_object('role', 'athlete'))::text, true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    execute 'reset role';
    return 'ok';
  exception when others then
    execute 'reset role';
    return 'denied: ' || sqlerrm;
  end;
end $$;

create or replace function pg_temp.expect(p_name text, p_got text, p_want text)
returns void language plpgsql as $$
begin
  if p_want = 'denied' and p_got like 'denied:%' then
    raise warning 'PASS  %  (%)', p_name, p_got; return;
  end if;
  if p_got = p_want then raise warning 'PASS  %', p_name; return; end if;
  raise exception 'FAIL  %: got [%], wanted [%]', p_name, p_got, p_want;
end $$;

create or replace function pg_temp.band(p_id uuid) returns text language sql as $$
  select coalesce(settings ->> 'age_band', '(none)') from public.athlete_profiles where id = p_id $$;

-- ─── Synthetic accounts ─────────────────────────────────────────────────────
-- a1 adult, t1 teen (16-17) with no age group yet, t2 teen who will add
-- consent later, k1 under 13, n1 no age group, c1 coach.
insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'adult@example.test'),
  ('b1000000-0000-0000-0000-000000000001', 'teen1@example.test'),
  ('b2000000-0000-0000-0000-000000000002', 'teen2@example.test'),
  ('c1000000-0000-0000-0000-000000000001', 'kid@example.test'),
  ('d1000000-0000-0000-0000-000000000001', 'noband@example.test');
insert into public.profiles (id, role, email, full_name)
select id, 'athlete', email, split_part(email, '@', 1) from auth.users;
insert into public.athlete_profiles (id, display_name)
select id, split_part(email, '@', 1) from auth.users;

\echo '--- 1. Age group: set once by the athlete'
select pg_temp.expect('adult picks 18_plus (app step writes nulls for guardian fields)',
  pg_temp.as_user('authenticated', 'a1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"18_plus","guardian_email":null,"guardian_attestation_at":null}' where id = auth.uid()$q$), 'ok');
select pg_temp.expect('adult band stored', pg_temp.band('a1000000-0000-0000-0000-000000000001'), '18_plus');

select pg_temp.expect('teen picks 16_to_17 with guardian email and consent',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"16_to_17","guardian_email":"parent@example.test","guardian_attestation_at":"2027-01-01T20:00:00Z"}' where id = auth.uid()$q$), 'ok');

select pg_temp.expect('teen then tries to switch to 18_plus',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"18_plus","guardian_email":null,"guardian_attestation_at":null}' where id = auth.uid()$q$), 'denied');
select pg_temp.expect('teen band unchanged', pg_temp.band('b1000000-0000-0000-0000-000000000001'), '16_to_17');

select pg_temp.expect('teen tries to wipe settings to {}',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = '{}' where id = auth.uid()$q$), 'denied');

select pg_temp.expect('teen tries an upsert that sets 18_plus',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$insert into public.athlete_profiles (id, display_name, settings) values (auth.uid(), 'teen1', '{"age_band":"18_plus"}') on conflict (id) do update set settings = excluded.settings$q$), 'denied');

select pg_temp.expect('teen edits display name, age group untouched',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set display_name = 'Teen One' where id = auth.uid()$q$), 'ok');

select pg_temp.expect('teen saves an unrelated settings key',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"units":"metric"}' where id = auth.uid()$q$), 'ok');

select pg_temp.expect('adult tries to downgrade to 13_to_15',
  pg_temp.as_user('authenticated', 'a1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"13_to_15"}' where id = auth.uid()$q$), 'denied');

select pg_temp.expect('teen2 picks 13_to_15 with no consent yet',
  pg_temp.as_user('authenticated', 'b2000000-0000-0000-0000-000000000002',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"13_to_15"}' where id = auth.uid()$q$), 'ok');
select pg_temp.expect('teen2 cannot switch to 18_plus before consent',
  pg_temp.as_user('authenticated', 'b2000000-0000-0000-0000-000000000002',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"18_plus"}' where id = auth.uid()$q$), 'denied');
select pg_temp.expect('teen2 consent without a guardian email is refused',
  pg_temp.as_user('authenticated', 'b2000000-0000-0000-0000-000000000002',
    $q$update public.athlete_profiles set settings = settings || '{"guardian_attestation_at":"2027-01-01T20:00:00Z"}' where id = auth.uid()$q$), 'denied');
select pg_temp.expect('teen2 adds guardian email and consent',
  pg_temp.as_user('authenticated', 'b2000000-0000-0000-0000-000000000002',
    $q$update public.athlete_profiles set settings = settings || '{"guardian_email":"parent2@example.test","guardian_attestation_at":"2027-01-01T20:00:00Z"}' where id = auth.uid()$q$), 'ok');
select pg_temp.expect('teen2 cannot change the guardian email once consent is on file',
  pg_temp.as_user('authenticated', 'b2000000-0000-0000-0000-000000000002',
    $q$update public.athlete_profiles set settings = settings || '{"guardian_email":"someone@example.test"}' where id = auth.uid()$q$), 'denied');

select pg_temp.expect('kid picks under_13',
  pg_temp.as_user('authenticated', 'c1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"under_13"}' where id = auth.uid()$q$), 'ok');
select pg_temp.expect('kid cannot then pick 18_plus',
  pg_temp.as_user('authenticated', 'c1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"18_plus"}' where id = auth.uid()$q$), 'denied');
select pg_temp.expect('adult cannot claim guardian consent',
  pg_temp.as_user('authenticated', 'd1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"18_plus","guardian_email":"x@example.test","guardian_attestation_at":"2027-01-01T20:00:00Z"}' where id = auth.uid()$q$), 'denied');
select pg_temp.expect('made-up age group is refused',
  pg_temp.as_user('authenticated', 'd1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"adult"}' where id = auth.uid()$q$), 'denied');
select pg_temp.expect('no-band athlete still has no band', pg_temp.band('d1000000-0000-0000-0000-000000000001'), '(none)');

select pg_temp.expect('support (service_role) corrects the kid to 13_to_15',
  pg_temp.as_user('service_role', null,
    $q$update public.athlete_profiles set settings = settings || '{"age_band":"13_to_15"}' where id = 'c1000000-0000-0000-0000-000000000001'$q$), 'ok');
select pg_temp.expect('kid band corrected', pg_temp.band('c1000000-0000-0000-0000-000000000001'), '13_to_15');

\echo '--- 2. Sharing flags'
select pg_temp.expect('adult turns on profile sharing',
  pg_temp.as_user('authenticated', 'a1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"profile_sharing_enabled":true}' where id = auth.uid()$q$), 'ok');
select pg_temp.expect('no-band athlete cannot turn on video sharing',
  pg_temp.as_user('authenticated', 'd1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"video_sharing_enabled":true}' where id = auth.uid()$q$), 'denied');
select pg_temp.expect('13_to_15 with no consent (kid after correction) cannot turn on sharing, even via server',
  pg_temp.as_user('service_role', null,
    $q$update public.athlete_profiles set settings = settings || '{"profile_sharing_enabled":true}' where id = 'c1000000-0000-0000-0000-000000000001'$q$), 'denied');
select pg_temp.expect('teen with consent turns on profile sharing',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$update public.athlete_profiles set settings = settings || '{"profile_sharing_enabled":true}' where id = auth.uid()$q$), 'ok');

\echo '--- 3. Adults-only camera games (server writer, like getServerScoreWriter)'
select pg_temp.expect('adult Collapse Runner attempt saves',
  pg_temp.as_user('service_role', null,
    $q$insert into public.challenge_attempts (athlete_id, challenge_slug, challenge_name, exercise_type, target_bpm, source) values ('a1000000-0000-0000-0000-000000000001', 'collapse-runner:arena:run', 'Collapse Runner', 'run', 0, 'heuristic')$q$), 'ok');
select pg_temp.expect('teen Collapse Runner attempt is refused',
  pg_temp.as_user('service_role', null,
    $q$insert into public.challenge_attempts (athlete_id, challenge_slug, challenge_name, exercise_type, target_bpm, source) values ('b1000000-0000-0000-0000-000000000001', 'collapse-runner:arena:run', 'Collapse Runner', 'run', 0, 'heuristic')$q$), 'denied');
select pg_temp.expect('no-band Move on Cue attempt is refused',
  pg_temp.as_user('service_role', null,
    $q$insert into public.challenge_attempts (athlete_id, challenge_slug, challenge_name, exercise_type, target_bpm, source) values ('d1000000-0000-0000-0000-000000000001', 'move-on-cue:arena:react', 'Move on Cue', 'react', 0, 'heuristic')$q$), 'denied');
select pg_temp.expect('teen tempo squat attempt (open to everyone) still saves',
  pg_temp.as_user('service_role', null,
    $q$insert into public.challenge_attempts (athlete_id, challenge_slug, challenge_name, exercise_type, target_bpm, source) values ('b1000000-0000-0000-0000-000000000001', 'tempo-squat:arena:squat', 'Tempo Squat', 'squat', 80, 'heuristic')$q$), 'ok');
select pg_temp.expect('an attempt cannot be relabelled as an adults-only game for a teen',
  pg_temp.as_user('service_role', null,
    $q$update public.challenge_attempts set challenge_slug = 'move-on-cue:arena:react' where athlete_id = 'b1000000-0000-0000-0000-000000000001'$q$), 'denied');
select pg_temp.expect('teen cannot insert attempts from the browser (existing rule)',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$insert into public.challenge_attempts (athlete_id, challenge_slug, challenge_name, exercise_type, target_bpm, source) values (auth.uid(), 'collapse-runner:arena:run', 'x', 'run', 0, 'heuristic')$q$), 'denied');

\echo '--- 4. Athlete Houze sharing'
select pg_temp.expect('adult link saves',
  pg_temp.as_user('service_role', null,
    $q$insert into public.athlete_houze_links (athlete_id, status, linked_at) values ('a1000000-0000-0000-0000-000000000001', 'linked', now())$q$), 'ok');
select pg_temp.expect('teen with consent link saves',
  pg_temp.as_user('service_role', null,
    $q$insert into public.athlete_houze_links (athlete_id, status, linked_at) values ('b1000000-0000-0000-0000-000000000001', 'linked', now())$q$), 'ok');
select pg_temp.expect('13_to_15 without consent link is refused',
  pg_temp.as_user('service_role', null,
    $q$insert into public.athlete_houze_links (athlete_id, status, linked_at) values ('c1000000-0000-0000-0000-000000000001', 'linked', now())$q$), 'denied');
select pg_temp.expect('no-band disconnected row saves',
  pg_temp.as_user('service_role', null,
    $q$insert into public.athlete_houze_links (athlete_id, status, disconnected_at) values ('d1000000-0000-0000-0000-000000000001', 'disconnected', now())$q$), 'ok');
select pg_temp.expect('no-band row cannot flip to linked',
  pg_temp.as_user('service_role', null,
    $q$update public.athlete_houze_links set status = 'linked' where athlete_id = 'd1000000-0000-0000-0000-000000000001'$q$), 'denied');
select pg_temp.expect('adult disconnects',
  pg_temp.as_user('service_role', null,
    $q$update public.athlete_houze_links set status = 'disconnected', disconnected_at = now() where athlete_id = 'a1000000-0000-0000-0000-000000000001'$q$), 'ok');

\echo '--- 5. Helpers stay off the browser'
select pg_temp.expect('signed-in athlete cannot read another athlete''s age group',
  pg_temp.as_user('authenticated', 'b1000000-0000-0000-0000-000000000001',
    $q$select public.athlete_age_band('a1000000-0000-0000-0000-000000000001')$q$), 'denied');
select pg_temp.expect('anon cannot call the sharing check',
  pg_temp.as_user('anon', null,
    $q$select public.athlete_sharing_eligible('a1000000-0000-0000-0000-000000000001')$q$), 'denied');
select pg_temp.expect('server reads the age group',
  (select public.athlete_age_band('a1000000-0000-0000-0000-000000000001')), '18_plus');

\echo 'ALL AGE-LOCK CHECKS PASSED'
