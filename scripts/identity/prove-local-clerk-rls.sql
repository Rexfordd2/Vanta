-- Local Clerk RLS proof. Refuses any non-loopback connection.
-- Rolls back the fixture rows. A failed assertion aborts the script.

do $$
begin
  if inet_server_addr() is not null
     and host(inet_server_addr()) not in ('127.0.0.1', '::1', '0.0.0.0') then
    raise exception 'refusing non-local database';
  end if;
end $$;

begin;

insert into vanta_identity.allowed_issuers (issuer, environment)
values ('https://outgoing-mite-62.clerk.accounts.dev', 'development')
on conflict (issuer) do nothing;

insert into public.profiles (id, role, email, full_name) values
  ('11111111-1111-4111-8111-111111111111', 'athlete', 'a@example.invalid', 'Athlete A'),
  ('22222222-2222-4222-8222-222222222222', 'athlete', 'b@example.invalid', 'Athlete B'),
  ('33333333-3333-4333-8333-333333333333', 'coach', 'coach@example.invalid', 'Coach A');

insert into public.athlete_profiles (id, display_name) values
  ('11111111-1111-4111-8111-111111111111', 'Athlete A'),
  ('22222222-2222-4222-8222-222222222222', 'Athlete B');

insert into public.coach_profiles (id) values
  ('33333333-3333-4333-8333-333333333333');

insert into vanta_identity.clerk_links (issuer, clerk_sub, profile_id) values
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_athlete_a', '11111111-1111-4111-8111-111111111111'),
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_athlete_b', '22222222-2222-4222-8222-222222222222'),
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_coach_a', '33333333-3333-4333-8333-333333333333');

insert into vanta_identity.role_grants (profile_id, role, granted_by) values
  ('11111111-1111-4111-8111-111111111111', 'athlete', 'local-proof'),
  ('22222222-2222-4222-8222-222222222222', 'athlete', 'local-proof'),
  ('33333333-3333-4333-8333-333333333333', 'coach', 'local-proof');

insert into public.teams (id, name, slug, sport)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'North', 'north-proof', 'track');

insert into public.sessions (id, athlete_id, movement_id) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 'first-step-acceleration');

insert into public.rep_captures (id, session_id, athlete_id, movement_id) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 'first-step-acceleration');

insert into public.rep_analyses (id, rep_capture_id, session_id, athlete_id, movement_id) values
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 'first-step-acceleration');

insert into public.coach_comments (athlete_id, coach_id, body) values
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'local proof comment');

insert into public.arena_matches (id, game_slug, match_type, created_by) values
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'proof', 'solo', '11111111-1111-4111-8111-111111111111');

insert into storage.objects (bucket_id, name)
values ('rep-videos', '11111111-1111-4111-8111-111111111111/proof.mp4');

do $$
begin
  if has_function_privilege('anon', 'public.consume_enrollment_invitation(uuid,uuid,text)', 'execute') then
    raise exception 'anon can execute consume_enrollment_invitation';
  end if;
  if has_function_privilege('authenticated', 'public.consume_enrollment_invitation(uuid,uuid,text)', 'execute') then
    raise exception 'authenticated can execute consume_enrollment_invitation';
  end if;
  if not has_function_privilege('service_role', 'public.consume_enrollment_invitation(uuid,uuid,text)', 'execute') then
    raise exception 'service_role lost consume_enrollment_invitation';
  end if;
  if has_function_privilege('authenticated', 'vanta_identity.grant_application_role(uuid,text,text)', 'execute') then
    raise exception 'authenticated can grant application roles';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') like '%auth.uid()%' or coalesce(with_check, '') like '%auth.uid()%')
  ) then
    raise exception 'auth.uid() remains in a policy';
  end if;
end $$;

select set_config(
  'request.jwt.claims',
  '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_athlete_b","role":"authenticated"}',
  true
);
set local role authenticated;

do $$
begin
  if (select count(*) from public.profiles) <> 1 then
    raise exception 'athlete B can see another profile';
  end if;
  if (select count(*) from public.sessions) <> 0 then
    raise exception 'athlete B can see another session';
  end if;
  if (select count(*) from public.rep_captures) <> 0 then
    raise exception 'athlete B can see another capture';
  end if;
  if (select count(*) from public.rep_analyses) <> 0 then
    raise exception 'athlete B can see another analysis';
  end if;
  if (select count(*) from public.coach_comments) <> 0 then
    raise exception 'athlete B can see another coaching comment';
  end if;
  if (select count(*) from public.arena_matches) <> 0 then
    raise exception 'athlete B can see another arena match';
  end if;
  if (select count(*) from storage.objects where bucket_id = 'rep-videos') <> 0 then
    raise exception 'athlete B can see another video object';
  end if;
  if vanta_identity.profile_id() is distinct from '22222222-2222-4222-8222-222222222222'::uuid then
    raise exception 'verified subject did not map to athlete B';
  end if;
end $$;

reset role;
select set_config(
  'request.jwt.claims',
  '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_unlinked","role":"authenticated"}',
  true
);
set local role authenticated;

do $$
begin
  if vanta_identity.profile_id() is not null then
    raise exception 'unlinked subject resolved to a profile';
  end if;
  if (select count(*) from public.profiles) <> 0
     or (select count(*) from public.sessions) <> 0
     or (select count(*) from public.rep_captures) <> 0
     or (select count(*) from storage.objects where bucket_id = 'rep-videos') <> 0 then
    raise exception 'unlinked subject can read owned rows';
  end if;
end $$;

reset role;
select set_config(
  'request.jwt.claims',
  '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_athlete_a","role":"authenticated","public_metadata":{"role":"admin"}}',
  true
);
set local role authenticated;

do $$
begin
  begin
    insert into vanta_identity.role_grants (profile_id, role, granted_by)
    values ('11111111-1111-4111-8111-111111111111', 'administrator', 'browser');
    raise exception 'athlete inserted an administrator grant';
  exception
    when insufficient_privilege then
      null;
  end;
  if vanta_identity.app_role() is distinct from 'athlete' then
    raise exception 'clerk public metadata changed the application role';
  end if;
end $$;

reset role;
select set_config(
  'request.jwt.claims',
  '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_coach_a","role":"authenticated"}',
  true
);
set local role authenticated;

do $$
begin
  begin
    insert into public.team_coaches (team_id, coach_id)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333');
    raise exception 'coach self-inserted a team membership';
  exception
    when insufficient_privilege or check_violation or raise_exception then
      if sqlerrm = 'coach self-inserted a team membership' then
        raise;
      end if;
  end;
end $$;

rollback;
