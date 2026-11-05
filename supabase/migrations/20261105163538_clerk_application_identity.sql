-- Clerk is Vanta's application identity. Supabase Auth passwords are not migrated.
-- This file does not delete profiles, billing rows, or storage objects.
-- It does not insert a Clerk issuer. Local seed data may allow the Development
-- issuer. Production must insert only its own production issuer.
-- Do not apply this file with `supabase db push --linked` while that command
-- targets the Vanta production project.

create schema if not exists vanta_identity;

revoke all on schema vanta_identity from public, anon, authenticated;
grant usage on schema vanta_identity to authenticated, service_role;

create table if not exists vanta_identity.allowed_issuers (
  issuer text primary key,
  environment text not null check (environment in ('development', 'production'))
);

-- The shared Development issuer is not inserted by this migration.
-- Local databases opt in through supabase/seed.sql. Production must insert
-- only its own production issuer after that issuer is approved.


create table if not exists vanta_identity.clerk_links (
  issuer text not null,
  clerk_sub text not null,
  profile_id uuid not null unique,
  linked_at timestamptz not null default timezone('utc', now()),
  revoked_at timestamptz,
  primary key (issuer, clerk_sub),
  check (clerk_sub !~* '@'),
  check (position('@' in issuer) = 0)
);

create table if not exists vanta_identity.role_grants (
  profile_id uuid not null,
  role text not null check (role in ('athlete', 'coach', 'administrator')),
  granted_by text not null,
  granted_at timestamptz not null default timezone('utc', now()),
  revoked_at timestamptz,
  primary key (profile_id, role)
);

alter table vanta_identity.allowed_issuers enable row level security;
alter table vanta_identity.clerk_links enable row level security;
alter table vanta_identity.role_grants enable row level security;
alter table vanta_identity.allowed_issuers force row level security;
alter table vanta_identity.clerk_links force row level security;
alter table vanta_identity.role_grants force row level security;

revoke all on table
  vanta_identity.allowed_issuers,
  vanta_identity.clerk_links,
  vanta_identity.role_grants
from public, anon, authenticated;

create or replace function vanta_identity.profile_id()
returns uuid
language sql
stable
security definer
set search_path = vanta_identity, public
as $$
  select link.profile_id
  from vanta_identity.clerk_links link
  join vanta_identity.allowed_issuers allowed
    on rtrim(allowed.issuer, '/') = rtrim(auth.jwt() ->> 'iss', '/')
  where link.issuer = allowed.issuer
    and link.clerk_sub = nullif(auth.jwt() ->> 'sub', '')
    and link.revoked_at is null
$$;

create or replace function vanta_identity.app_role()
returns text
language sql
stable
security definer
set search_path = vanta_identity, public
as $$
  select case grant_row.role
    when 'administrator' then 'admin'
    else grant_row.role
  end
  from vanta_identity.role_grants grant_row
  where grant_row.profile_id = vanta_identity.profile_id()
    and grant_row.revoked_at is null
    and grant_row.role in ('athlete', 'coach', 'administrator')
  order by case grant_row.role
    when 'administrator' then 0
    when 'coach' then 1
    when 'athlete' then 2
    else 3
  end
  limit 1
$$;

revoke all on function vanta_identity.profile_id() from public, anon;
revoke all on function vanta_identity.app_role() from public, anon;
grant execute on function vanta_identity.profile_id() to authenticated, service_role;
grant execute on function vanta_identity.app_role() to authenticated, service_role;

create or replace function public.current_vanta_session()
returns table (profile_id uuid, app_role text)
language sql
stable
security invoker
set search_path = vanta_identity, public
as $$
  select vanta_identity.profile_id(), vanta_identity.app_role()
$$;

revoke all on function public.current_vanta_session() from public, anon;
grant execute on function public.current_vanta_session() to authenticated;

create or replace function vanta_identity.provision_clerk_profile(
  p_issuer text,
  p_clerk_sub text,
  p_email text,
  p_full_name text
)
returns uuid
language plpgsql
security definer
set search_path = vanta_identity, public
as $$
declare
  v_profile uuid;
  v_email text := lower(trim(p_email));
begin
  if p_issuer is null
     or p_clerk_sub is null
     or p_clerk_sub ~* '@'
     or not exists (
       select 1 from vanta_identity.allowed_issuers allowed
       where allowed.issuer = rtrim(p_issuer, '/')
     ) then
    raise exception 'clerk issuer is not allowed' using errcode = '42501';
  end if;

  select link.profile_id
  into v_profile
  from vanta_identity.clerk_links link
  where link.issuer = rtrim(p_issuer, '/')
    and link.clerk_sub = p_clerk_sub;

  if found then
    return case when exists (
      select 1 from vanta_identity.clerk_links link
      where link.profile_id = v_profile and link.revoked_at is null
    ) then v_profile else null end;
  end if;

  if to_regclass('public.profiles') is null then
    raise exception 'profiles table is not available' using errcode = '42P01';
  end if;

  v_profile := gen_random_uuid();
  insert into public.profiles (id, role, email, full_name)
  values (v_profile, 'athlete', v_email, coalesce(nullif(trim(p_full_name), ''), 'Vanta athlete'));

  insert into vanta_identity.clerk_links (issuer, clerk_sub, profile_id)
  values (rtrim(p_issuer, '/'), p_clerk_sub, v_profile);

  insert into vanta_identity.role_grants (profile_id, role, granted_by)
  values (v_profile, 'athlete', 'verified-clerk-session')
  on conflict (profile_id, role) do nothing;

  return v_profile;
end;
$$;

revoke all on function vanta_identity.provision_clerk_profile(text, text, text, text)
  from public, anon, authenticated;
grant execute on function vanta_identity.provision_clerk_profile(text, text, text, text)
  to service_role;

create or replace function public.provision_clerk_profile(
  p_issuer text,
  p_clerk_sub text,
  p_email text,
  p_full_name text
)
returns uuid
language sql
security invoker
set search_path = vanta_identity, public
as $$
  select vanta_identity.provision_clerk_profile(p_issuer, p_clerk_sub, p_email, p_full_name)
$$;

revoke all on function public.provision_clerk_profile(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.provision_clerk_profile(text, text, text, text)
  to service_role;

do $$
declare
  constraint_name text;
begin
  if to_regclass('public.profiles') is null then
    return;
  end if;

  select con.conname
  into constraint_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  join pg_class ref on ref.oid = con.confrelid
  join pg_namespace refn on refn.oid = ref.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'profiles'
    and con.contype = 'f'
    and refn.nspname = 'auth'
    and ref.relname = 'users';

  if constraint_name is not null then
    execute format('alter table public.profiles drop constraint %I', constraint_name);
  end if;
end $$;

do $$
begin
  if to_regtype('public.user_role') is null then
    return;
  end if;

  execute $fn$
    create or replace function public.current_user_role()
    returns public.user_role
    language sql
    stable
    security definer
    set search_path = vanta_identity, public
    as $body$
      select case vanta_identity.app_role()
        when 'athlete' then 'athlete'::public.user_role
        when 'coach' then 'coach'::public.user_role
        when 'admin' then 'admin'::public.user_role
        else null
      end
    $body$
  $fn$;

  comment on function public.current_user_role() is
    'Application role from vanta_identity.role_grants for the verified Clerk subject. JWT role=authenticated, user_metadata, and Clerk public metadata grant nothing.';

  revoke all on function public.current_user_role() from public, anon;
  grant execute on function public.current_user_role() to authenticated, service_role;
end $$;

-- Explicit Clerk identity replacements.
-- Each statement names one reviewed function or policy.
-- The shared Development issuer is not inserted here.

CREATE OR REPLACE FUNCTION public.arena_advance_finalists(p_event_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_event public.arena_events%rowtype;
  v_take integer;
  v_count integer := 0;
begin
  if vanta_identity.profile_id() is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    raise exception 'not the host' using errcode = '42501';
  end if;
  select * into v_event from public.arena_events where id = p_event_id for update;
  if not found or v_event.format <> 'qualifier_final' then
    raise exception 'not a qualifier event' using errcode = '22023';
  end if;
  if v_event.qualifier_match_id is null then
    raise exception 'qualifier not started' using errcode = '22023';
  end if;

  v_take := v_event.finalist_count;

  update public.arena_event_members
  set is_finalist = false
  where event_id = p_event_id;

  with ranked as (
    select
      r.athlete_id,
      row_number() over (order by r.score desc nulls last, r.completed_at asc) as place
    from public.arena_match_results r
    join public.arena_event_members m
      on m.event_id = p_event_id
     and m.athlete_id = r.athlete_id
    where r.match_id = v_event.qualifier_match_id
      and r.leaderboard_eligible
      and m.member_status <> 'disqualified'
      and not exists (
        select 1 from public.arena_event_flags f
        where f.event_id = p_event_id
          and f.result_id = r.id
          and f.kind = 'disqualified'
      )
  )
  update public.arena_event_members m
  set is_finalist = true
  from ranked
  where m.event_id = p_event_id
    and m.athlete_id = ranked.athlete_id
    and ranked.place <= v_take;

  select count(*) into v_count
  from public.arena_event_members
  where event_id = p_event_id
    and is_finalist;

  if v_count < 2 then
    raise exception 'need two eligible finalists' using errcode = '22023';
  end if;

  perform public.arena_log_event_action(
    p_event_id,
    'advance_finalists',
    null,
    null,
    v_count::text,
    jsonb_build_object('finalist_count', v_count)
  );
  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_cancel_event(p_event_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    return 'forbidden';
  end if;
  update public.arena_events
  set status = 'cancelled',
      completed_at = timezone('utc', now())
  where id = p_event_id
    and status in ('lobby', 'live')
    and created_by = v_uid;
  if not found then
    return 'closed';
  end if;
  perform public.arena_log_event_action(p_event_id, 'cancel', null, null, 'host cancelled', '{}'::jsonb);
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_cancel_room(p_room_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_room public.arena_rooms%rowtype;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;

  select * into v_room from public.arena_rooms where id = p_room_id for update;
  if not found then
    return 'invalid';
  end if;
  if v_room.created_by is distinct from v_uid then
    return 'forbidden';
  end if;
  if v_room.status in ('complete', 'cancelled') then
    return 'closed';
  end if;

  update public.arena_rooms
  set
    status = 'cancelled',
    current_turn_athlete_id = null
  where id = v_room.id;

  if v_room.match_id is not null then
    update public.arena_matches
    set status = 'cancelled'
    where id = v_room.match_id
      and status in ('draft', 'open', 'active');
  end if;

  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_close_event_game(p_event_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_event public.arena_events%rowtype;
begin
  if vanta_identity.profile_id() is null then
    return 'unauthenticated';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    return 'forbidden';
  end if;
  select * into v_event from public.arena_events where id = p_event_id for update;
  if not found or v_event.current_match_id is null then
    return 'invalid';
  end if;

  update public.arena_matches
  set status = 'complete',
      completed_at = timezone('utc', now())
  where id = v_event.current_match_id
    and status in ('open', 'active');

  update public.arena_events
  set current_turn_athlete_id = null
  where id = p_event_id;

  perform public.arena_recompute_match_ranks(v_event.current_match_id);
  perform public.arena_log_event_action(
    p_event_id,
    'close_game',
    null,
    null,
    v_event.current_game_slug,
    jsonb_build_object('match_id', v_event.current_match_id)
  );
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_consume_code_attempt(p_bucket text, p_limit integer DEFAULT 20, p_window interval DEFAULT '00:10:00'::interval)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_key text;
  v_hits integer;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    return false;
  end if;
  v_key := encode(sha256(convert_to(p_bucket || ':' || v_uid::text, 'UTF8')), 'hex');

  delete from public.arena_code_attempts
  where bucket = p_bucket
    and window_start < v_now - interval '1 day';

  insert into public.arena_code_attempts as a (bucket, actor_key, window_start, hits)
  values (p_bucket, v_key, v_now, 1)
  on conflict (bucket, actor_key) do update
  set
    hits = case when a.window_start <= v_now - p_window then 1 else a.hits + 1 end,
    window_start = case when a.window_start <= v_now - p_window then v_now else a.window_start end
  returning hits into v_hits;

  return v_hits <= p_limit;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_create_crew(p_code_hash text, p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid crew code' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.arena_crew_members m
    where m.athlete_id = v_uid
      and m.member_status = 'joined'
  ) then
    raise exception 'already in a crew' using errcode = '22023';
  end if;

  insert into public.arena_crews (created_by, code_hash, name)
  values (v_uid, v_hash, btrim(p_name))
  returning id into v_id;

  insert into public.arena_crew_members (crew_id, athlete_id, seed_order)
  values (v_id, v_uid, 1);

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_create_event(p_code_hash text, p_name text, p_location_label text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_format arena_event_format, p_games text[], p_capacity integer, p_finalist_count integer, p_generic_display boolean, p_sponsor_label text, p_venue_audio_cues boolean, p_rules_snapshot jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_capacity integer := coalesce(p_capacity, 24);
  v_finalists integer := coalesce(p_finalist_count, 4);
  v_id uuid;
  v_game text;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid event code' using errcode = '22023';
  end if;
  if p_ends_at <= p_starts_at then
    raise exception 'event window invalid' using errcode = '22023';
  end if;
  if v_capacity < 2 or v_capacity > 48 then
    v_capacity := 24;
  end if;
  if v_finalists < 2 or v_finalists > 8 then
    v_finalists := 4;
  end if;
  if p_games is null or cardinality(p_games) < 1 then
    raise exception 'games required' using errcode = '22023';
  end if;
  foreach v_game in array p_games loop
    if v_game not in (
      'just-lift',
      'perfect-rep',
      'flight',
      'launch',
      'react',
      'beat-drop'
    ) then
      raise exception 'unsupported event game' using errcode = '22023';
    end if;
  end loop;

  insert into public.arena_events (
    created_by,
    code_hash,
    name,
    location_label,
    starts_at,
    ends_at,
    format,
    games_offered,
    current_game_slug,
    capacity,
    finalist_count,
    generic_display,
    venue_audio_cues,
    sponsor_label,
    rules_snapshot,
    expires_at
  )
  values (
    v_uid,
    v_hash,
    btrim(p_name),
    btrim(p_location_label),
    p_starts_at,
    p_ends_at,
    p_format,
    p_games,
    p_games[1],
    v_capacity,
    v_finalists,
    coalesce(p_generic_display, false),
    coalesce(p_venue_audio_cues, false),
    nullif(btrim(coalesce(p_sponsor_label, '')), ''),
    coalesce(p_rules_snapshot, '{}'::jsonb),
    p_ends_at + interval '6 hours'
  )
  returning id into v_id;

  insert into public.arena_event_members (event_id, athlete_id, seed_order)
  values (v_id, v_uid, 1);

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_create_room(p_code_hash text, p_format arena_room_format, p_game_slug text, p_capacity integer, p_rules_snapshot jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_capacity integer := p_capacity;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid room code' using errcode = '22023';
  end if;
  if p_game_slug not in ('just-lift', 'react') then
    raise exception 'unsupported party game' using errcode = '22023';
  end if;
  if p_format = 'head_to_head' then
    v_capacity := 2;
  elsif v_capacity is null or v_capacity < 2 or v_capacity > 12 then
    v_capacity := 12;
  end if;

  insert into public.arena_rooms (
    created_by,
    code_hash,
    format,
    game_slug,
    capacity,
    rules_snapshot,
    expires_at
  )
  values (
    v_uid,
    v_hash,
    p_format,
    p_game_slug,
    v_capacity,
    coalesce(p_rules_snapshot, '{}'::jsonb),
    timezone('utc', now()) + interval '8 hours'
  )
  returning id into v_id;

  insert into public.arena_room_members (room_id, athlete_id, seed_order)
  values (v_id, v_uid, 1);

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_disband_crew(p_crew_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if vanta_identity.profile_id() is null then
    return 'unauthenticated';
  end if;
  if not public.is_arena_crew_host(p_crew_id) then
    return 'forbidden';
  end if;
  update public.arena_crew_members
  set member_status = 'left'
  where crew_id = p_crew_id
    and member_status = 'joined';
  update public.arena_crews
  set status = 'disbanded'
  where id = p_crew_id
    and created_by = vanta_identity.profile_id()
    and status = 'active';
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_end_event(p_event_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_event public.arena_events%rowtype;
begin
  if vanta_identity.profile_id() is null then
    return 'unauthenticated';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    return 'forbidden';
  end if;
  select * into v_event from public.arena_events where id = p_event_id for update;
  if not found then
    return 'invalid';
  end if;
  if v_event.current_match_id is not null then
    update public.arena_matches
    set status = 'complete',
        completed_at = coalesce(completed_at, timezone('utc', now()))
    where id = v_event.current_match_id
      and status in ('open', 'active', 'draft');
    perform public.arena_recompute_match_ranks(v_event.current_match_id);
  end if;
  update public.arena_events
  set status = 'complete',
      completed_at = timezone('utc', now()),
      current_turn_athlete_id = null
  where id = p_event_id
    and status in ('lobby', 'live', 'final');
  perform public.arena_log_event_action(p_event_id, 'end_event', null, null, 'complete', '{}'::jsonb);
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_ensure_active_season()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_id uuid;
  v_start timestamptz := timezone('utc', now());
  v_end timestamptz := timezone('utc', now()) + interval '84 days';
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;

  update public.arena_seasons
  set status = 'complete'
  where status in ('upcoming', 'active')
    and ends_at <= timezone('utc', now());

  select id into v_id
  from public.arena_seasons
  where status in ('upcoming', 'active')
    and starts_at <= timezone('utc', now())
    and ends_at > timezone('utc', now())
  order by starts_at desc
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.arena_seasons (
    name,
    starts_at,
    ends_at,
    eligible_games,
    status
  )
  values (
    'Arena Season ' || to_char(v_start, 'YYYY-MM'),
    v_start,
    v_end,
    array['just-lift', 'perfect-rep', 'flight', 'launch', 'react', 'beat-drop'],
    'active'
  )
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_event_display(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_event public.arena_events%rowtype;
  v_current_label text := null;
  v_next_label text := null;
  v_current_score numeric := null;
  v_record jsonb := null;
  v_board jsonb := '[]'::jsonb;
  v_latest_label text := null;
  v_latest_score numeric := null;
  v_latest_at timestamptz := null;
  v_phase text;
begin
  if v_uid is null then
    return null;
  end if;
  select * into v_event from public.arena_events where id = p_event_id;
  if not found then
    return null;
  end if;
  if v_event.created_by is distinct from v_uid
     and not public.is_arena_event_member(p_event_id) then
    return null;
  end if;

  v_phase := case
    when v_event.format = 'qualifier_final' and v_event.status = 'final' then 'Final'
    when v_event.format = 'qualifier_final' and v_event.status = 'complete' then 'Final result'
    when v_event.format = 'qualifier_final' then 'Qualifier'
    when v_event.status = 'complete' then 'Final result'
    else 'Open board'
  end;

  if v_event.current_turn_athlete_id is not null then
    v_current_label := public.arena_event_member_label(p_event_id, v_event.current_turn_athlete_id);
    if v_event.current_match_id is not null then
      select r.score into v_current_score
      from public.arena_match_results r
      where r.match_id = v_event.current_match_id
        and r.athlete_id = v_event.current_turn_athlete_id;
    end if;
  end if;

  select public.arena_event_member_label(p_event_id, m.athlete_id)
  into v_next_label
  from public.arena_event_members m
  where m.event_id = p_event_id
    and m.member_status = 'joined'
    and (v_event.status <> 'final' or m.is_finalist)
    and (
      v_event.current_match_id is null
      or not exists (
        select 1 from public.arena_match_results r
        where r.match_id = v_event.current_match_id
          and r.athlete_id = m.athlete_id
      )
    )
    and m.athlete_id is distinct from v_event.current_turn_athlete_id
  order by m.seed_order
  limit 1;

  if v_event.current_match_id is not null then
    select coalesce(
      jsonb_agg(
        jsonb_build_object('rank', q.place, 'label', q.label, 'score', q.score)
        order by q.place
      ),
      '[]'::jsonb
    )
    into v_board
    from (
      select
        public.arena_event_member_label(p_event_id, r.athlete_id) as label,
        r.score,
        row_number() over (order by r.score desc nulls last, r.completed_at asc) as place
      from public.arena_match_results r
      join public.arena_event_members m
        on m.event_id = p_event_id and m.athlete_id = r.athlete_id
      where r.match_id = v_event.current_match_id
        and r.leaderboard_eligible
        and m.member_status <> 'disqualified'
        and not exists (
          select 1 from public.arena_event_flags f
          where f.event_id = p_event_id
            and f.result_id = r.id
            and f.kind = 'disqualified'
        )
    ) q;

    select
      public.arena_event_member_label(p_event_id, r.athlete_id),
      r.score,
      r.completed_at
    into v_latest_label, v_latest_score, v_latest_at
    from public.arena_match_results r
    where r.match_id = v_event.current_match_id
      and r.leaderboard_eligible
    order by r.completed_at desc
    limit 1;

    if v_latest_score is not null
       and not exists (
         select 1
         from public.arena_match_results other
         where other.match_id = v_event.current_match_id
           and other.completed_at < v_latest_at
           and other.leaderboard_eligible
           and other.score is not null
           and other.score >= v_latest_score
       ) then
      v_record := jsonb_build_object('label', v_latest_label, 'score', v_latest_score);
    end if;
  end if;

  return jsonb_build_object(
    'eventName', v_event.name,
    'locationLabel', v_event.location_label,
    'format', v_event.format,
    'status', v_event.status,
    'game', coalesce(v_event.current_game_slug, v_event.games_offered[1]),
    'phaseLabel', v_phase,
    'currentAthlete', v_current_label,
    'currentScore', v_current_score,
    'nextAthlete', v_next_label,
    'leaderboard', coalesce(v_board, '[]'::jsonb),
    'recordNotification', v_record,
    'sponsorLabel', v_event.sponsor_label,
    'venueAudioCues', v_event.venue_audio_cues
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_finalize_match_result(p_match_id uuid, p_challenge_attempt_id uuid)
 RETURNS arena_match_results
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_match public.arena_matches%rowtype;
  v_attempt public.challenge_attempts%rowtype;
  v_room public.arena_rooms%rowtype;
  v_root_authority text;
  v_score numeric;
  v_class public.arena_measurement_class;
  v_row public.arena_match_results%rowtype;
  v_joined integer;
  v_scored integer;
  v_objective text;
  v_movement text;
  v_load text;
  v_bpm text;
  v_key text;
  v_slug text;
  v_att_version text;
  v_expected_movement text;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;

  if p_challenge_attempt_id is null then
    raise exception 'canonical attempt required' using errcode = '22023';
  end if;

  select * into v_match from public.arena_matches where id = p_match_id for update;
  if not found then
    raise exception 'match not found' using errcode = '22023';
  end if;

  if v_match.status not in ('open', 'active') then
    raise exception 'match is not accepting results' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.arena_match_players p
    where p.match_id = p_match_id
      and p.athlete_id = v_uid
      and p.join_status = 'joined'
  ) then
    raise exception 'not a joined participant' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.arena_match_results r
    where r.match_id = p_match_id and r.athlete_id = v_uid
  ) then
    select * into v_row
    from public.arena_match_results r
    where r.match_id = p_match_id and r.athlete_id = v_uid;
    if v_match.room_id is not null then
      perform public.arena_sync_room_after_score(v_match.room_id);
    end if;
    if v_match.event_id is not null then
      perform public.arena_sync_event_after_score(v_match.event_id);
    end if;
    return v_row;
  end if;

  if v_match.room_id is not null then
    select * into v_room from public.arena_rooms where id = v_match.room_id for update;
    if found then
      if exists (
        select 1 from public.arena_room_members m
        where m.room_id = v_room.id
          and m.athlete_id = v_uid
          and m.turn_outcome is not null
      ) then
        raise exception 'turn_closed' using errcode = '22023';
      end if;
      if v_room.status = 'live'
         and v_room.current_turn_athlete_id is distinct from v_uid then
        raise exception 'not_your_turn' using errcode = '22023';
      end if;
    end if;
  end if;

  select * into v_attempt
  from public.challenge_attempts a
  where a.id = p_challenge_attempt_id;
  if not found then
    raise exception 'challenge attempt not found' using errcode = '22023';
  end if;
  if v_attempt.athlete_id is distinct from v_uid then
    raise exception 'challenge attempt is not owned by the participant'
      using errcode = '42501';
  end if;
  if v_attempt.source = 'demo' then
    raise exception 'demo_not_competitive' using errcode = '22023';
  end if;
  if v_attempt.score_status is distinct from 'finalized' then
    raise exception 'attempt_not_finalized' using errcode = '22023';
  end if;
  if v_attempt.score_authority not in ('server_analysis', 'server_local_device', 'server_copy') then
    raise exception 'attempt_not_server_scored' using errcode = '42501';
  end if;

  v_root_authority := v_attempt.score_authority;
  if v_root_authority = 'server_copy' then
    select s.score_authority into v_root_authority
    from public.challenge_attempts s
    where s.id = v_attempt.source_attempt_id;
  end if;

  if v_attempt.arena_match_id is not null then
    if v_attempt.arena_match_id is distinct from p_match_id then
      raise exception 'attempt_not_for_match' using errcode = '42501';
    end if;
  elsif not (v_match.match_type = 'async_duel' and v_match.created_by = v_uid) then
    raise exception 'attempt_not_for_match' using errcode = '42501';
  end if;

  v_slug := v_match.game_slug;
  if (v_slug = 'react') is distinct from (v_root_authority = 'server_local_device') then
    raise exception 'incompatible_game' using errcode = '22023';
  end if;

  v_objective := coalesce(
    nullif(v_match.rules_snapshot ->> 'objective', ''),
    nullif(v_attempt.raw_output #>> '{arena,objective}', ''),
    'technique'
  );
  if v_slug = 'just-lift' then
    if not (
      v_attempt.challenge_slug like 'just-lift%'
      or v_attempt.challenge_slug = 'metronome-free'
      or coalesce(v_attempt.raw_output #>> '{arena,gameSlug}', '') = 'just-lift'
    ) then
      raise exception 'incompatible_game' using errcode = '22023';
    end if;
  elsif v_slug is distinct from v_attempt.challenge_slug
    and v_attempt.challenge_slug not like v_slug || '%'
    and coalesce(v_attempt.raw_output #>> '{arena,gameSlug}', '') is distinct from v_slug
  then
    raise exception 'incompatible_game' using errcode = '22023';
  end if;

  v_expected_movement := nullif(btrim(coalesce(v_match.rules_snapshot ->> 'exerciseType', '')), '');
  if v_expected_movement is not null
     and v_attempt.exercise_type is distinct from v_expected_movement then
    raise exception 'incompatible_rules' using errcode = '22023';
  end if;

  v_att_version := nullif(btrim(coalesce(v_attempt.raw_output #>> '{arena,scoringVersion}', '')), '');
  if v_att_version is not null and v_att_version is distinct from v_match.scoring_version then
    raise exception 'stale_scoring_version' using errcode = '22023';
  end if;

  if v_attempt.source = 'unavailable' then
    v_class := 'unavailable';
    v_score := null;
  elsif v_slug = 'react' then
    v_class := 'local_device';
    v_score := v_attempt.movement_score;
  else
    v_class := 'camera_estimated';
    if v_slug = 'beat-drop' or v_objective = 'rhythm' then
      v_score := coalesce(v_attempt.rhythm_score, v_attempt.tempo_accuracy);
    elsif v_objective = 'velocity' then
      if v_attempt.source in ('pose', 'velocity')
         and v_attempt.velocity_avg_mps is not null
         and v_attempt.velocity_avg_mps > 0 then
        v_score := v_attempt.movement_score;
      else
        v_score := null;
      end if;
    else
      v_score := v_attempt.movement_score;
    end if;
  end if;

  if v_score is not null and (v_score < 0 or v_score > 1000) then
    v_score := null;
  end if;
  if v_score is null and v_class <> 'manual' then
    v_class := 'unavailable';
  end if;
  if v_class = 'unavailable' then
    v_score := null;
  end if;

  v_movement := coalesce(
    nullif(v_match.rules_snapshot ->> 'exerciseType', ''),
    v_attempt.exercise_type
  );
  v_load := coalesce(
    nullif(v_match.rules_snapshot ->> 'loadClass', ''),
    nullif(v_attempt.raw_output #>> '{arena,loadClass}', ''),
    'bodyweight'
  );
  v_bpm := coalesce(
    nullif(v_match.rules_snapshot ->> 'targetBpm', ''),
    nullif(v_attempt.raw_output #>> '{arena,targetBpm}', '')
  );

  v_key := public.arena_key_part(v_match.game_slug)
    || '|' || public.arena_key_part(v_match.rules_version)
    || '|' || public.arena_key_part(v_match.scoring_version)
    || '|' || v_class::text;

  if v_slug = 'react' then
    v_key := v_key || '|rounds=5';
  elsif v_slug = 'just-lift' then
    v_key := v_key
      || '|load=' || public.arena_key_part(v_load)
      || '|movement=' || public.arena_key_part(v_movement)
      || '|objective=' || public.arena_key_part(v_objective);
    if v_objective = 'rhythm' and v_bpm is not null then
      v_key := v_key || '|bpm=' || public.arena_key_part(v_bpm);
    end if;
  elsif v_movement is not null then
    v_key := v_key || '|movement=' || public.arena_key_part(v_movement);
  end if;

  insert into public.arena_match_results (
    match_id,
    athlete_id,
    challenge_attempt_id,
    rep_analysis_id,
    score,
    measurement_class,
    scoring_version,
    rules_version,
    comparable_key,
    attempt_source,
    confidence,
    score_authority
  )
  values (
    p_match_id,
    v_uid,
    p_challenge_attempt_id,
    v_attempt.rep_analysis_id,
    v_score,
    v_class,
    v_match.scoring_version,
    v_match.rules_version,
    v_key,
    v_attempt.source,
    v_attempt.confidence,
    v_attempt.score_authority
  )
  returning * into v_row;

  update public.arena_match_players
  set
    final_score = v_row.score,
    measurement_class = v_row.measurement_class,
    completed_at = v_row.completed_at
  where match_id = p_match_id
    and athlete_id = v_uid;

  perform public.arena_recompute_match_ranks(p_match_id);

  select
    count(*) filter (where p.join_status = 'joined'),
    count(*) filter (
      where p.join_status = 'joined'
        and exists (
          select 1
          from public.arena_match_results r
          where r.match_id = p.match_id
            and r.athlete_id = p.athlete_id
        )
    )
  into v_joined, v_scored
  from public.arena_match_players p
  where p.match_id = p_match_id;

  if v_match.match_type = 'solo' and v_match.status = 'active' then
    update public.arena_matches
    set status = 'complete',
        completed_at = timezone('utc', now())
    where id = p_match_id
      and status = 'active';
  elsif v_joined >= 2 and v_joined = v_scored and v_match.status = 'active' then
    update public.arena_matches
    set status = 'complete',
        completed_at = timezone('utc', now())
    where id = p_match_id
      and status = 'active';
  end if;

  if v_match.room_id is not null then
    perform public.arena_sync_room_after_score(v_match.room_id);
  end if;
  if v_match.event_id is not null then
    perform public.arena_sync_event_after_score(v_match.event_id);
  end if;

  return v_row;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_flag_event_result(p_event_id uuid, p_result_id uuid, p_kind text, p_reason text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_result public.arena_match_results%rowtype;
  v_kind text := lower(btrim(coalesce(p_kind, '')));
begin
  if vanta_identity.profile_id() is null then
    return 'unauthenticated';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    return 'forbidden';
  end if;
  if v_kind not in ('flagged', 'disqualified') then
    return 'invalid';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    return 'reason_required';
  end if;

  select * into v_result from public.arena_match_results where id = p_result_id;
  if not found then
    return 'invalid';
  end if;
  if not exists (
    select 1 from public.arena_matches m
    where m.id = v_result.match_id
      and m.event_id = p_event_id
  ) then
    return 'invalid';
  end if;

  begin
    insert into public.arena_event_flags (
      event_id, result_id, athlete_id, kind, reason, created_by
    )
    values (
      p_event_id, p_result_id, v_result.athlete_id, v_kind, btrim(p_reason), vanta_identity.profile_id()
    );
  exception
    when unique_violation then
      null;
  end;

  if v_kind = 'disqualified' then
    update public.arena_event_members
    set member_status = 'disqualified'
    where event_id = p_event_id
      and athlete_id = v_result.athlete_id;
  elsif v_kind = 'flagged' then
    update public.arena_event_members
    set member_status = 'flagged'
    where event_id = p_event_id
      and athlete_id = v_result.athlete_id
      and member_status = 'joined';
  end if;

  perform public.arena_log_event_action(
    p_event_id,
    case when v_kind = 'disqualified' then 'disqualify' else 'flag_attempt' end,
    v_result.athlete_id,
    p_result_id,
    btrim(p_reason),
    jsonb_build_object('kind', v_kind)
  );
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_grant_achievement(p_achievement_type text, p_title text, p_season_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if p_achievement_type not in (
    'first_win',
    'five_wins',
    'new_pr',
    'three_week_streak',
    'event_champion',
    'crew_champion',
    'most_improved'
  ) then
    raise exception 'unknown achievement' using errcode = '22023';
  end if;
  insert into public.arena_achievements (
    athlete_id,
    season_id,
    achievement_type,
    title
  )
  values (
    v_uid,
    p_season_id,
    p_achievement_type,
    btrim(p_title)
  )
  on conflict do nothing;
  select id into v_id
  from public.arena_achievements
  where athlete_id = v_uid
    and achievement_type = p_achievement_type
    and season_id is not distinct from p_season_id
  limit 1;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_host_complete_room(p_room_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_room public.arena_rooms%rowtype;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;

  select * into v_room
  from public.arena_rooms
  where id = p_room_id
  for update;

  if not found then
    return 'invalid';
  end if;
  if v_room.created_by is distinct from v_uid then
    return 'forbidden';
  end if;
  if v_room.status = 'complete' then
    return 'ok';
  end if;
  if v_room.status <> 'live' then
    return 'not_live';
  end if;

  update public.arena_rooms
  set
    status = 'complete',
    current_turn_athlete_id = null,
    completed_at = timezone('utc', now())
  where id = v_room.id
    and status = 'live';

  if v_room.match_id is not null then
    update public.arena_matches
    set status = 'complete'
    where id = v_room.match_id
      and status in ('open', 'active');
  end if;

  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_join_crew_core(p_code_hash text)
 RETURNS TABLE(result text, crew_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_crew public.arena_crews%rowtype;
  v_count integer;
  v_seed integer;
begin
  if v_uid is null then
    return query select 'unauthenticated'::text, null::uuid;
    return;
  end if;
  if char_length(v_hash) <> 64 then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  select * into v_crew from public.arena_crews where code_hash = v_hash for update;
  if not found then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  if v_crew.status <> 'active' then
    return query select 'closed'::text, v_crew.id;
    return;
  end if;

  if exists (
    select 1 from public.arena_crew_members m
    where m.crew_id = v_crew.id
      and m.athlete_id = v_uid
      and m.member_status = 'joined'
  ) then
    return query select 'already_joined'::text, v_crew.id;
    return;
  end if;

  if exists (
    select 1 from public.arena_crew_members m
    where m.athlete_id = v_uid
      and m.member_status = 'joined'
  ) then
    return query select 'in_other_crew'::text, v_crew.id;
    return;
  end if;

  select count(*) into v_count
  from public.arena_crew_members m
  where m.crew_id = v_crew.id
    and m.member_status = 'joined';
  if v_count >= 8 then
    return query select 'full'::text, v_crew.id;
    return;
  end if;

  select coalesce(max(m.seed_order), 0) + 1 into v_seed
  from public.arena_crew_members m
  where m.crew_id = v_crew.id;

  insert into public.arena_crew_members (crew_id, athlete_id, seed_order, member_status)
  values (v_crew.id, v_uid, v_seed, 'joined')
  on conflict (crew_id, athlete_id) do update
    set member_status = 'joined',
        seed_order = excluded.seed_order;

  return query select 'ok'::text, v_crew.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_join_event_core(p_code_hash text)
 RETURNS TABLE(result text, event_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_event public.arena_events%rowtype;
  v_count integer;
  v_seed integer;
begin
  if v_uid is null then
    return query select 'unauthenticated'::text, null::uuid;
    return;
  end if;
  if char_length(v_hash) <> 64 then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  select * into v_event
  from public.arena_events e
  where e.code_hash = v_hash
  for update;

  if not found then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  if v_event.status in ('complete', 'cancelled', 'final')
     or v_event.expires_at <= timezone('utc', now()) then
    if exists (
      select 1 from public.arena_event_members m
      where m.event_id = v_event.id and m.athlete_id = v_uid
    ) then
      return query select 'already_joined'::text, v_event.id;
      return;
    end if;
    return query select 'closed'::text, v_event.id;
    return;
  end if;

  if exists (
    select 1 from public.arena_event_members m
    where m.event_id = v_event.id and m.athlete_id = v_uid
  ) then
    return query select 'already_joined'::text, v_event.id;
    return;
  end if;

  select count(*) into v_count
  from public.arena_event_members m
  where m.event_id = v_event.id;

  if v_count >= v_event.capacity then
    return query select 'full'::text, v_event.id;
    return;
  end if;

  select coalesce(max(m.seed_order), 0) + 1 into v_seed
  from public.arena_event_members m
  where m.event_id = v_event.id;

  insert into public.arena_event_members (event_id, athlete_id, seed_order)
  values (v_event.id, v_uid, v_seed);

  if v_event.status = 'live'
     and v_event.current_match_id is not null then
    insert into public.arena_match_players (match_id, athlete_id, join_status, seed_order)
    select v_event.current_match_id, v_uid, 'joined', v_seed
    from public.arena_matches m
    where m.id = v_event.current_match_id
      and m.status in ('open', 'active')
    on conflict (match_id, athlete_id) do nothing;
    perform public.arena_sync_event_after_score(v_event.id);
  end if;

  return query select 'ok'::text, v_event.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_join_room_core(p_code_hash text)
 RETURNS TABLE(result text, room_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_room public.arena_rooms%rowtype;
  v_count integer;
  v_seed integer;
begin
  if v_uid is null then
    return query select 'unauthenticated'::text, null::uuid;
    return;
  end if;
  if char_length(v_hash) <> 64 then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  select * into v_room
  from public.arena_rooms r
  where r.code_hash = v_hash
  for update;

  if not found then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  if v_room.status in ('complete', 'cancelled') or v_room.expires_at <= timezone('utc', now()) then
    if v_room.status = 'lobby' and v_room.expires_at <= timezone('utc', now()) then
      update public.arena_rooms
      set status = 'cancelled'
      where id = v_room.id
        and status = 'lobby';
    end if;
    return query select 'closed'::text, v_room.id;
    return;
  end if;

  if v_room.status <> 'lobby' then
    if exists (
      select 1
      from public.arena_room_members m
      where m.room_id = v_room.id
        and m.athlete_id = v_uid
    ) then
      return query select 'already_joined'::text, v_room.id;
      return;
    end if;
    return query select 'started'::text, v_room.id;
    return;
  end if;

  if exists (
    select 1
    from public.arena_room_members m
    where m.room_id = v_room.id
      and m.athlete_id = v_uid
  ) then
    return query select 'already_joined'::text, v_room.id;
    return;
  end if;

  select count(*) into v_count
  from public.arena_room_members m
  where m.room_id = v_room.id;

  if v_count >= v_room.capacity then
    return query select 'full'::text, v_room.id;
    return;
  end if;

  select coalesce(max(m.seed_order), 0) + 1 into v_seed
  from public.arena_room_members m
  where m.room_id = v_room.id;

  insert into public.arena_room_members (room_id, athlete_id, seed_order)
  values (v_room.id, v_uid, v_seed);

  return query select 'ok'::text, v_room.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_leave_crew(p_crew_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_crew public.arena_crews%rowtype;
  v_remaining integer;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;
  select * into v_crew from public.arena_crews where id = p_crew_id for update;
  if not found then
    return 'invalid';
  end if;
  if v_crew.created_by = v_uid then
    select count(*) into v_remaining
    from public.arena_crew_members m
    where m.crew_id = p_crew_id
      and m.member_status = 'joined'
      and m.athlete_id is distinct from v_uid;
    if v_remaining > 0 then
      return 'captain';
    end if;
    update public.arena_crews
    set status = 'disbanded'
    where id = p_crew_id;
  end if;
  update public.arena_crew_members
  set member_status = 'left'
  where crew_id = p_crew_id
    and athlete_id = v_uid
    and member_status = 'joined';
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_leave_event(p_event_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_event public.arena_events%rowtype;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;
  select * into v_event from public.arena_events where id = p_event_id;
  if not found then
    return 'invalid';
  end if;
  if v_event.status <> 'lobby' then
    return 'started';
  end if;
  if v_event.created_by = v_uid then
    return 'host';
  end if;
  delete from public.arena_event_members
  where event_id = p_event_id
    and athlete_id = v_uid;
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_leave_room(p_room_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_room public.arena_rooms%rowtype;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;

  select * into v_room from public.arena_rooms where id = p_room_id for update;
  if not found then
    return 'invalid';
  end if;
  if v_room.created_by = v_uid then
    return 'host';
  end if;
  if v_room.status <> 'lobby' then
    return 'started';
  end if;

  delete from public.arena_room_members
  where room_id = p_room_id
    and athlete_id = v_uid;

  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_log_event_action(p_event_id uuid, p_action text, p_target_athlete_id uuid DEFAULT NULL::uuid, p_target_result_id uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.arena_event_actions (
    event_id, actor_id, action, target_athlete_id, target_result_id, reason, payload
  )
  values (
    p_event_id,
    vanta_identity.profile_id(),
    p_action,
    p_target_athlete_id,
    p_target_result_id,
    p_reason,
    coalesce(p_payload, '{}'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_play_again(p_room_id uuid, p_code_hash text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_room public.arena_rooms%rowtype;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid room code' using errcode = '22023';
  end if;

  select * into v_room
  from public.arena_rooms
  where id = p_room_id
  for update;

  if not found then
    raise exception 'room not found' using errcode = '22023';
  end if;
  if v_room.created_by is distinct from v_uid then
    raise exception 'not the host' using errcode = '42501';
  end if;
  if v_room.status <> 'complete' then
    raise exception 'room is not complete' using errcode = '22023';
  end if;
  if v_room.game_slug not in ('just-lift', 'react') then
    raise exception 'unsupported party game' using errcode = '22023';
  end if;

  insert into public.arena_rooms (
    created_by,
    code_hash,
    format,
    game_slug,
    capacity,
    attempts_per_player,
    rules_snapshot,
    expires_at
  )
  values (
    v_uid,
    v_hash,
    v_room.format,
    v_room.game_slug,
    v_room.capacity,
    v_room.attempts_per_player,
    v_room.rules_snapshot,
    timezone('utc', now()) + interval '8 hours'
  )
  returning id into v_id;

  insert into public.arena_room_members (room_id, athlete_id, seed_order)
  select v_id, m.athlete_id, m.seed_order
  from public.arena_room_members m
  where m.room_id = v_room.id
  order by m.seed_order;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_redeem_invite_core(p_secret_hash text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_secret_hash, '')));
  v_invite public.arena_invites%rowtype;
  v_match public.arena_matches%rowtype;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;
  if char_length(v_hash) <> 64 then
    return 'invalid';
  end if;

  select *
  into v_invite
  from public.arena_invites i
  where i.token_hash = v_hash or i.short_code_hash = v_hash
  for update;

  if not found then
    return 'invalid';
  end if;

  if v_invite.status = 'revoked' then
    return 'revoked';
  end if;

  if v_invite.status = 'redeemed' then
    if v_invite.redeemed_by = v_uid then
      return 'already_redeemed';
    end if;
    return 'replay';
  end if;

  if v_invite.status <> 'pending' or v_invite.expires_at <= timezone('utc', now()) then
    if v_invite.status = 'pending' then
      update public.arena_invites
      set status = 'expired'
      where id = v_invite.id;
    end if;
    return 'expired';
  end if;

  select * into v_match from public.arena_matches where id = v_invite.match_id for update;
  if not found then
    return 'invalid';
  end if;

  if v_match.status in ('complete', 'cancelled') then
    return 'closed';
  end if;

  if v_match.created_by = v_uid then
    return 'self';
  end if;

  insert into public.arena_match_players (match_id, athlete_id, join_status, seed_order)
  values (v_match.id, v_uid, 'joined', 2)
  on conflict (match_id, athlete_id) do update
    set join_status = 'joined'
    where public.arena_match_players.join_status = 'invited';

  update public.arena_invites
  set
    status = 'redeemed',
    redeemed_at = timezone('utc', now()),
    redeemed_by = v_uid
  where id = v_invite.id
    and status = 'pending';

  if not found then
    return 'replay';
  end if;

  if v_match.status = 'open' then
    update public.arena_matches
    set status = 'active'
    where id = v_match.id
      and status = 'open';
  end if;

  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_room_display(p_room_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_room public.arena_rooms%rowtype;
  v_current_label text := null;
  v_next_label text := null;
  v_current_score numeric := null;
  v_record jsonb := null;
  v_board jsonb := '[]'::jsonb;
  v_latest_label text := null;
  v_latest_score numeric := null;
  v_latest_at timestamptz := null;
begin
  if v_uid is null then
    return null;
  end if;

  select * into v_room from public.arena_rooms where id = p_room_id;
  if not found then
    return null;
  end if;

  if v_room.created_by is distinct from v_uid
     and not public.is_arena_room_member(p_room_id) then
    return null;
  end if;

  if v_room.current_turn_athlete_id is not null then
    v_current_label := public.arena_display_label(v_room.current_turn_athlete_id);
    if v_room.match_id is not null then
      select r.score into v_current_score
      from public.arena_match_results r
      where r.match_id = v_room.match_id
        and r.athlete_id = v_room.current_turn_athlete_id;
    end if;
  end if;

  select public.arena_display_label(m.athlete_id)
  into v_next_label
  from public.arena_room_members m
  where m.room_id = p_room_id
    and (
      v_room.match_id is null
      or not exists (
        select 1
        from public.arena_match_results r
        where r.match_id = v_room.match_id
          and r.athlete_id = m.athlete_id
      )
    )
    and m.athlete_id is distinct from v_room.current_turn_athlete_id
  order by m.seed_order
  limit 1;

  if v_room.match_id is not null then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'rank', q.final_rank,
          'label', q.label,
          'score', q.score
        )
        order by q.sort_score desc nulls last, q.completed_at asc nulls last, q.seed_order
      ),
      '[]'::jsonb
    )
    into v_board
    from (
      select
        m.seed_order,
        public.arena_display_label(m.athlete_id) as label,
        p.final_rank,
        p.final_score as score,
        p.completed_at,
        p.final_score as sort_score
      from public.arena_room_members m
      left join public.arena_match_players p
        on p.match_id = v_room.match_id
       and p.athlete_id = m.athlete_id
      where m.room_id = p_room_id
    ) q;

    select
      public.arena_display_label(r.athlete_id),
      r.score,
      r.completed_at
    into v_latest_label, v_latest_score, v_latest_at
    from public.arena_match_results r
    where r.match_id = v_room.match_id
    order by r.completed_at desc
    limit 1;

    if v_latest_score is not null
       and not exists (
         select 1
         from public.arena_match_results other
         where other.match_id = v_room.match_id
           and other.completed_at < v_latest_at
           and other.score is not null
           and other.score >= v_latest_score
       ) then
      v_record := jsonb_build_object(
        'label', v_latest_label,
        'score', v_latest_score
      );
    end if;
  end if;

  return jsonb_build_object(
    'game', v_room.game_slug,
    'format', v_room.format,
    'status', v_room.status,
    'rulesLabel', coalesce(v_room.rules_snapshot ->> 'exerciseType', v_room.game_slug),
    'currentAthlete', v_current_label,
    'currentScore', v_current_score,
    'nextAthlete', v_next_label,
    'leaderboard', coalesce(v_board, '[]'::jsonb),
    'recordNotification', v_record
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_room_resolve_turn(p_room_id uuid, p_reason text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_room public.arena_rooms%rowtype;
  v_current uuid;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;
  if p_reason not in ('no_score_taken', 'host_skipped', 'turn_timeout') then
    return 'invalid';
  end if;

  select * into v_room from public.arena_rooms where id = p_room_id for update;
  if not found then
    return 'invalid';
  end if;
  if not (
    v_room.created_by = v_uid
    or exists (
      select 1 from public.arena_room_members m
      where m.room_id = p_room_id and m.athlete_id = v_uid
    )
  ) then
    return 'forbidden';
  end if;
  if v_room.status <> 'live' or v_room.match_id is null then
    return 'not_live';
  end if;

  v_current := v_room.current_turn_athlete_id;
  if v_current is null then
    return 'no_turn';
  end if;

  if exists (
    select 1 from public.arena_match_results r
    where r.match_id = v_room.match_id and r.athlete_id = v_current
  ) then
    perform public.arena_sync_room_after_score(p_room_id);
    return 'already_scored';
  end if;

  if p_reason = 'no_score_taken' and v_uid is distinct from v_current then
    return 'forbidden';
  end if;
  if p_reason = 'host_skipped' and v_uid is distinct from v_room.created_by then
    return 'forbidden';
  end if;
  if p_reason = 'turn_timeout'
     and (
       v_room.turn_started_at is null
       or v_room.turn_started_at > timezone('utc', now()) - interval '5 minutes'
     ) then
    return 'too_early';
  end if;

  update public.arena_room_members
  set
    turn_outcome = 'no_score',
    turn_outcome_reason = p_reason,
    turn_outcome_at = timezone('utc', now())
  where room_id = p_room_id
    and athlete_id = v_current
    and turn_outcome is null;

  perform public.arena_sync_room_after_score(p_room_id);
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_rotate_crew_code(p_crew_id uuid, p_code_hash text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid crew code' using errcode = '22023';
  end if;
  if not public.is_arena_crew_host(p_crew_id) then
    raise exception 'not the host' using errcode = '42501';
  end if;
  update public.arena_crews
  set code_hash = v_hash
  where id = p_crew_id
    and status = 'active'
    and created_by = v_uid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_rotate_event_code(p_event_id uuid, p_code_hash text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid event code' using errcode = '22023';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    raise exception 'not the host' using errcode = '42501';
  end if;

  update public.arena_events
  set code_hash = v_hash
  where id = p_event_id
    and status = 'lobby'
    and created_by = v_uid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_rotate_room_code(p_room_id uuid, p_code_hash text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid room code' using errcode = '22023';
  end if;
  if not public.is_arena_room_host(p_room_id) then
    raise exception 'not the host' using errcode = '42501';
  end if;

  update public.arena_rooms
  set code_hash = v_hash
  where id = p_room_id
    and status = 'lobby'
    and created_by = v_uid;

  if not found then
    raise exception 'room is not in lobby' using errcode = '22023';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_season_competition_rows(p_season_id uuid)
 RETURNS TABLE(competitor_key text, is_you boolean, label text, crew_id uuid, crew_name text, match_key text, match_type arena_match_type, game_slug text, event_key text, score numeric, comparable_key text, measurement_class arena_measurement_class, completed_at timestamp with time zone, leaderboard_eligible boolean, disqualified boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_season public.arena_seasons%rowtype;
begin
  if v_uid is null then
    return;
  end if;
  select * into v_season from public.arena_seasons where id = p_season_id;
  if not found then
    return;
  end if;

  return query
  select
    left(encode(sha256(convert_to('athlete:' || p_season_id::text || ':' || r.athlete_id::text, 'UTF8')), 'hex'), 24),
    r.athlete_id = v_uid,
    public.arena_display_label(r.athlete_id),
    mem.crew_id,
    c.name,
    left(encode(sha256(convert_to('match:' || p_season_id::text || ':' || r.match_id::text, 'UTF8')), 'hex'), 24),
    m.match_type,
    m.game_slug,
    case
      when m.event_id is null then null
      else left(encode(sha256(convert_to('event:' || p_season_id::text || ':' || m.event_id::text, 'UTF8')), 'hex'), 24)
    end,
    r.score,
    r.comparable_key,
    r.measurement_class,
    r.completed_at,
    r.leaderboard_eligible,
    exists (
      select 1 from public.arena_event_flags f
      where f.result_id = r.id
        and f.kind = 'disqualified'
    )
  from public.arena_match_results r
  join public.arena_matches m on m.id = r.match_id
  left join public.arena_crew_members mem
    on mem.athlete_id = r.athlete_id
   and mem.member_status = 'joined'
  left join public.arena_crews c
    on c.id = mem.crew_id
   and c.status = 'active'
  where m.status = 'complete'
    and m.match_type in ('async_duel', 'live_duel', 'group', 'event')
    and m.game_slug = any (v_season.eligible_games)
    and r.completed_at >= v_season.starts_at
    and r.completed_at <= v_season.ends_at
    and r.leaderboard_eligible
    and r.score is not null
    and r.measurement_class in (
      'camera_verified',
      'camera_estimated',
      'connected_hardware',
      'local_device'
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_set_event_audio(p_event_id uuid, p_enabled boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if vanta_identity.profile_id() is null then
    return 'unauthenticated';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    return 'forbidden';
  end if;
  update public.arena_events
  set venue_audio_cues = coalesce(p_enabled, false)
  where id = p_event_id
    and created_by = vanta_identity.profile_id()
    and status in ('lobby', 'live', 'final');
  perform public.arena_log_event_action(
    p_event_id,
    'set_audio',
    null,
    null,
    case when coalesce(p_enabled, false) then 'venue cues on' else 'venue cues off' end,
    jsonb_build_object('venue_audio_cues', coalesce(p_enabled, false))
  );
  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_start_event_game(p_event_id uuid, p_game_slug text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_event public.arena_events%rowtype;
  v_count integer;
  v_match_id uuid;
  v_first uuid;
  v_is_final boolean := false;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  select * into v_event from public.arena_events where id = p_event_id for update;
  if not found then
    raise exception 'event not found' using errcode = '22023';
  end if;
  if v_event.created_by is distinct from v_uid then
    raise exception 'not the host' using errcode = '42501';
  end if;
  if v_event.status in ('complete', 'cancelled') then
    raise exception 'event closed' using errcode = '22023';
  end if;
  if p_game_slug is null or not (p_game_slug = any (v_event.games_offered)) then
    raise exception 'game not offered' using errcode = '22023';
  end if;
  if v_event.current_match_id is not null then
    if exists (
      select 1 from public.arena_matches m
      where m.id = v_event.current_match_id
        and m.status in ('open', 'active')
    ) then
      raise exception 'game already live' using errcode = '22023';
    end if;
  end if;

  select count(*) into v_count
  from public.arena_event_members m
  where m.event_id = p_event_id
    and m.member_status <> 'withdrawn';
  if v_count < 2 then
    raise exception 'event needs at least two athletes' using errcode = '22023';
  end if;

  if v_event.format = 'qualifier_final'
     and v_event.qualifier_match_id is not null
     and v_event.final_match_id is null then
    if not exists (
      select 1 from public.arena_event_members m
      where m.event_id = p_event_id
        and m.is_finalist
        and m.member_status = 'joined'
    ) then
      raise exception 'advance finalists first' using errcode = '22023';
    end if;
    v_is_final := true;
  end if;

  insert into public.arena_matches (
    created_by,
    game_slug,
    match_type,
    status,
    visibility,
    event_id,
    rules_snapshot
  )
  values (
    v_uid,
    p_game_slug,
    'event',
    'open',
    'event_display',
    p_event_id,
    v_event.rules_snapshot
  )
  returning id into v_match_id;

  insert into public.arena_match_players (match_id, athlete_id, join_status, seed_order)
  select v_match_id, m.athlete_id, 'joined', m.seed_order
  from public.arena_event_members m
  where m.event_id = p_event_id
    and m.member_status = 'joined'
    and (not v_is_final or m.is_finalist)
  order by m.seed_order;

  update public.arena_matches
  set status = 'active'
  where id = v_match_id
    and status = 'open';

  select p.athlete_id into v_first
  from public.arena_match_players p
  where p.match_id = v_match_id
  order by p.seed_order
  limit 1;

  update public.arena_events
  set
    status = case when v_is_final then 'final'::public.arena_event_status else 'live'::public.arena_event_status end,
    current_game_slug = p_game_slug,
    current_match_id = v_match_id,
    qualifier_match_id = case
      when v_is_final then qualifier_match_id
      when format = 'qualifier_final' then v_match_id
      else qualifier_match_id
    end,
    final_match_id = case when v_is_final then v_match_id else final_match_id end,
    current_turn_athlete_id = v_first,
    started_at = coalesce(started_at, timezone('utc', now()))
  where id = p_event_id;

  perform public.arena_log_event_action(
    p_event_id,
    'start_game',
    v_first,
    null,
    p_game_slug,
    jsonb_build_object('match_id', v_match_id, 'final', v_is_final)
  );
  return v_match_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.arena_start_room(p_room_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_room public.arena_rooms%rowtype;
  v_count integer;
  v_match_id uuid;
  v_match_type public.arena_match_type;
  v_first uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;

  select * into v_room from public.arena_rooms where id = p_room_id for update;
  if not found then
    raise exception 'room not found' using errcode = '22023';
  end if;
  if v_room.created_by is distinct from v_uid then
    raise exception 'not the host' using errcode = '42501';
  end if;
  if v_room.status <> 'lobby' then
    if v_room.match_id is not null then
      return v_room.match_id;
    end if;
    raise exception 'room is not in lobby' using errcode = '22023';
  end if;
  if v_room.expires_at <= timezone('utc', now()) then
    update public.arena_rooms
    set status = 'cancelled'
    where id = v_room.id and status = 'lobby';
    raise exception 'room expired' using errcode = '22023';
  end if;

  select count(*) into v_count
  from public.arena_room_members m
  where m.room_id = v_room.id;

  if v_room.format = 'head_to_head' and v_count <> 2 then
    raise exception 'head to head needs two athletes' using errcode = '22023';
  end if;
  if v_room.format = 'score_attack' and (v_count < 2 or v_count > 12) then
    raise exception 'score attack needs 2 to 12 athletes' using errcode = '22023';
  end if;

  v_match_type := case
    when v_room.format = 'head_to_head' then 'live_duel'::public.arena_match_type
    else 'group'::public.arena_match_type
  end;

  insert into public.arena_matches (
    created_by,
    game_slug,
    match_type,
    status,
    visibility,
    room_id,
    rules_snapshot
  )
  values (
    v_uid,
    v_room.game_slug,
    v_match_type,
    'open',
    'participants',
    v_room.id,
    v_room.rules_snapshot
  )
  returning id into v_match_id;

  insert into public.arena_match_players (match_id, athlete_id, join_status, seed_order)
  select v_match_id, m.athlete_id, 'joined', m.seed_order
  from public.arena_room_members m
  where m.room_id = v_room.id
  order by m.seed_order;

  update public.arena_matches
  set status = 'active'
  where id = v_match_id
    and status = 'open';

  select m.athlete_id into v_first
  from public.arena_room_members m
  where m.room_id = v_room.id
  order by m.seed_order
  limit 1;

  update public.arena_rooms
  set
    status = 'live',
    match_id = v_match_id,
    current_turn_athlete_id = v_first,
    started_at = timezone('utc', now())
  where id = v_room.id
    and status = 'lobby';

  return v_match_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.current_vanta_session()
 RETURNS TABLE(profile_id uuid, app_role text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'vanta_identity', 'public'
AS $function$
  select vanta_identity.profile_id(), vanta_identity.app_role()
$function$;

CREATE OR REPLACE FUNCTION public.finalize_enrollment_invitation_acceptance(p_full_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := vanta_identity.profile_id();
  v_email text;
  v_full_name text := nullif(btrim(coalesce(p_full_name, '')), '');
  v_invite public.enrollment_invitations%rowtype;
  v_latest public.enrollment_invitations%rowtype;
  v_existing_profile public.profiles%rowtype;
  v_first_name text;
  v_last_name text;
  v_team_id uuid;
  v_parts text[];
  v_team_slug text;
  v_team_name text;
  v_role public.user_role;
  v_updated int;
begin
  if v_uid is null then
    return 'invalid';
  end if;

  if v_full_name is null then
    return 'invalid';
  end if;

  -- Profile email is written by provision_clerk_profile from the verified
  -- Clerk session. It is not read from auth.users, and end users cannot change it.
  select lower(btrim(p.email))
  into v_email
  from public.profiles p
  where p.id = v_uid;

  if v_email is null or v_email = '' then
    return 'invalid';
  end if;

  -- Idempotent success when this Auth user already completed enrollment.
  select *
  into v_existing_profile
  from public.profiles p
  where p.id = v_uid;

  if found then
    select *
    into v_latest
    from public.enrollment_invitations ei
    where ei.email = v_email
      and ei.auth_user_id = v_uid
      and ei.status = 'accepted'
    order by ei.accepted_at desc nulls last
    limit 1;

    if found then
      return 'already_completed';
    end if;

    -- Profile exists without a matching accepted invitation: still treat as
    -- completed for reload/retry safety when no pending invitation remains.
    if not exists (
      select 1
      from public.enrollment_invitations ei
      where ei.email = v_email
        and ei.status = 'pending'
        and ei.expires_at > now()
    ) then
      return 'already_completed';
    end if;
  end if;

  select *
  into v_invite
  from public.enrollment_invitations ei
  where ei.email = v_email
    and ei.status = 'pending'
  order by ei.created_at desc
  limit 1
  for update;

  if not found then
    select *
    into v_latest
    from public.enrollment_invitations ei
    where ei.email = v_email
    order by ei.created_at desc
    limit 1;

    if not found then
      return 'invalid';
    end if;

    if v_latest.status = 'revoked' then
      return 'revoked';
    end if;

    if v_latest.status = 'expired'
       or v_latest.expires_at <= now() then
      return 'expired';
    end if;

    if v_latest.status = 'accepted'
       and v_latest.auth_user_id = v_uid then
      return 'already_completed';
    end if;

    if v_latest.status = 'accepted' then
      return 'invalid';
    end if;

    return 'invalid';
  end if;

  if v_invite.expires_at <= now() then
    update public.enrollment_invitations
    set
      status = 'expired',
      updated_at = now()
    where id = v_invite.id
      and status = 'pending';
    return 'expired';
  end if;

  if v_invite.role = 'athlete' then
    v_role := 'athlete';
  elsif v_invite.role = 'coach' then
    v_role := 'coach';
  else
    return 'invalid';
  end if;

  v_parts := regexp_split_to_array(v_full_name, '\s+');
  v_first_name := v_parts[1];
  if coalesce(array_length(v_parts, 1), 0) > 1 then
    v_last_name := array_to_string(v_parts[2:array_length(v_parts, 1)], ' ');
  else
    v_last_name := null;
  end if;

  -- Resolve athlete team before any writes so no_team cannot leave partial rows.
  if v_role = 'athlete' then
    v_team_id := v_invite.team_id;

    if v_team_id is null then
      if v_invite.invited_by is null then
        return 'no_team';
      end if;

      select tc.team_id
      into v_team_id
      from public.team_coaches tc
      where tc.coach_id = v_invite.invited_by
        and tc.is_active = true
      order by tc.assigned_at asc
      limit 1;

      if v_team_id is null then
        return 'no_team';
      end if;
    end if;
  end if;

  insert into public.profiles as p (
    id,
    role,
    email,
    full_name,
    onboarding_completed,
    updated_at
  )
  values (
    v_uid,
    v_role,
    v_email,
    v_full_name,
    false,
    timezone('utc', now())
  )
  on conflict (id) do update
  set
    role = excluded.role,
    email = excluded.email,
    full_name = excluded.full_name,
    updated_at = excluded.updated_at;

  if v_role = 'athlete' then
    insert into public.athlete_profiles as ap (
      id,
      display_name,
      first_name,
      last_name,
      updated_at
    )
    values (
      v_uid,
      v_full_name,
      v_first_name,
      v_last_name,
      timezone('utc', now())
    )
    on conflict (id) do update
    set
      display_name = excluded.display_name,
      first_name = excluded.first_name,
      last_name = excluded.last_name,
      updated_at = excluded.updated_at;

    insert into public.team_athletes as ta (
      team_id,
      athlete_id,
      is_active,
      metadata,
      updated_at
    )
    values (
      v_team_id,
      v_uid,
      true,
      jsonb_build_object(
        'source', 'invite_accept',
        'invited_by_coach_id', v_invite.invited_by,
        'invitation_id', v_invite.id
      ),
      timezone('utc', now())
    )
    on conflict (team_id, athlete_id) do update
    set
      is_active = true,
      metadata = coalesce(ta.metadata, '{}'::jsonb) || excluded.metadata,
      updated_at = excluded.updated_at;
  else
    insert into public.coach_profiles as cp (
      id,
      updated_at
    )
    values (
      v_uid,
      timezone('utc', now())
    )
    on conflict (id) do update
    set updated_at = excluded.updated_at;

    if not exists (
      select 1
      from public.team_coaches tc
      where tc.coach_id = v_uid
        and tc.is_active = true
    ) then
      v_team_slug := 'coach-' || v_uid::text;
      v_team_name := left(v_full_name || '''s team', 200);

      insert into public.teams as t (
        slug,
        name,
        sport,
        owner_coach_id,
        settings
      )
      values (
        v_team_slug,
        v_team_name,
        'General',
        v_uid,
        jsonb_build_object('source', 'default_team_bootstrap')
      )
      on conflict (slug) do update
      set
        name = excluded.name,
        owner_coach_id = coalesce(t.owner_coach_id, excluded.owner_coach_id)
      returning id into v_team_id;

      if v_team_id is null then
        select t.id into v_team_id from public.teams t where t.slug = v_team_slug;
      end if;

      if v_team_id is null then
        raise exception 'coach_team_bootstrap_failed';
      end if;

      insert into public.team_coaches as tc (
        team_id,
        coach_id,
        role,
        is_active,
        metadata
      )
      values (
        v_team_id,
        v_uid,
        'head',
        true,
        jsonb_build_object('source', 'default_team_bootstrap')
      )
      on conflict (team_id, coach_id) do update
      set
        is_active = true,
        updated_at = timezone('utc', now());
    end if;
  end if;

  insert into vanta_identity.role_grants (profile_id, role, granted_by)
  values (
    v_uid,
    case v_role when 'admin' then 'administrator' else v_role::text end,
    'verified-invitation'
  )
  on conflict (profile_id, role) do update
  set
    revoked_at = null,
    granted_by = excluded.granted_by,
    granted_at = timezone('utc', now());

  update public.enrollment_invitations
  set
    status = 'accepted',
    accepted_at = now(),
    auth_user_id = coalesce(auth_user_id, v_uid),
    updated_at = now()
  where id = v_invite.id
    and status = 'pending'
    and email = v_email
    and expires_at > now();

  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'invitation_consume_failed';
  end if;

  return 'completed';
exception
  when others then
    if SQLERRM in ('invitation_consume_failed', 'coach_team_bootstrap_failed') then
      raise;
    end if;
    raise;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_crew_host(p_crew_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.arena_crews c
    where c.id = p_crew_id
      and c.created_by = (select vanta_identity.profile_id())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_crew_member(p_crew_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.arena_crew_members m
    where m.crew_id = p_crew_id
      and m.athlete_id = (select vanta_identity.profile_id())
      and m.member_status = 'joined'
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_event_host(p_event_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.arena_events e
    where e.id = p_event_id
      and e.created_by = (select vanta_identity.profile_id())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_event_member(p_event_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.arena_event_members m
    where m.event_id = p_event_id
      and m.athlete_id = (select vanta_identity.profile_id())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_match_host(p_match_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.arena_matches m
    where m.id = p_match_id
      and m.created_by = (select vanta_identity.profile_id())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_match_participant(p_match_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.arena_match_players p
    where p.match_id = p_match_id
      and p.athlete_id = (select vanta_identity.profile_id())
      and p.join_status in ('invited', 'joined', 'forfeited')
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_room_host(p_room_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.arena_rooms r
    where r.id = p_room_id
      and r.created_by = (select vanta_identity.profile_id())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_arena_room_member(p_room_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.arena_room_members m
    where m.room_id = p_room_id
      and m.athlete_id = (select vanta_identity.profile_id())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_assigned_athlete(target_athlete_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(
    select 1
    from public.team_coaches tc
    join public.team_athletes ta
      on ta.team_id = tc.team_id
    where tc.coach_id = vanta_identity.profile_id()
      and tc.is_active
      and ta.is_active
      and ta.athlete_id = target_athlete_id
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_shared_team_coach(target_coach_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(
    select 1
    from public.team_coaches self_tc
    join public.team_coaches target_tc
      on target_tc.team_id = self_tc.team_id
    where self_tc.coach_id = vanta_identity.profile_id()
      and target_tc.coach_id = target_coach_id
      and self_tc.is_active
      and target_tc.is_active
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_team_athlete(target_team_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(
    select 1
    from public.team_athletes ta
    where ta.team_id = target_team_id
      and ta.athlete_id = vanta_identity.profile_id()
      and ta.is_active
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_team_coach(target_team_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(
    select 1
    from public.team_coaches tc
    where tc.team_id = target_team_id
      and tc.coach_id = vanta_identity.profile_id()
      and tc.is_active
  )
$function$;

CREATE OR REPLACE FUNCTION public.tg_arena_player_client_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_match public.arena_matches%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  select * into v_match from public.arena_matches m where m.id = new.match_id;
  if not found
     or v_match.created_by is distinct from vanta_identity.profile_id()
     or v_match.match_type not in ('solo', 'async_duel')
     or v_match.room_id is not null
     or v_match.event_id is not null
     or v_match.status <> 'draft' then
    raise exception 'arena players are seated by the server'
      using errcode = '42501';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.tg_arena_player_join_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' and current_user in ('authenticated', 'anon') then
    if new.athlete_id is distinct from vanta_identity.profile_id() then
      raise exception 'athletes may only add themselves to a match'
        using errcode = '42501';
    end if;
    if new.join_status not in ('joined', 'invited') then
      raise exception 'invalid initial join_status'
        using errcode = '22023';
    end if;
    if new.final_score is not null or new.final_rank is not null then
      raise exception 'arena player scores cannot be written by the client'
        using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.join_status is distinct from old.join_status then
    if not (
      (old.join_status = 'invited' and new.join_status in ('joined', 'declined'))
      or (old.join_status = 'joined' and new.join_status = 'forfeited')
    ) then
      raise exception 'illegal arena join_status transition: % -> %', old.join_status, new.join_status
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$function$;

drop policy if exists "achievements_insert" on "public"."achievements";
create policy "achievements_insert" on "public"."achievements" as permissive for insert to authenticated with check (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "achievements_select" on "public"."achievements";
create policy "achievements_select" on "public"."achievements" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "arena_achievements_select" on "public"."arena_achievements";
create policy "arena_achievements_select" on "public"."arena_achievements" as permissive for select to authenticated using ((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)));

drop policy if exists "arena_crew_members_select" on "public"."arena_crew_members";
create policy "arena_crew_members_select" on "public"."arena_crew_members" as permissive for select to authenticated using (((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_crew_host(crew_id) OR is_arena_crew_member(crew_id)));

drop policy if exists "arena_crews_select" on "public"."arena_crews";
create policy "arena_crews_select" on "public"."arena_crews" as permissive for select to authenticated using (((created_by = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_crew_member(id)));

drop policy if exists "arena_event_members_select" on "public"."arena_event_members";
create policy "arena_event_members_select" on "public"."arena_event_members" as permissive for select to authenticated using (((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_event_host(event_id) OR is_arena_event_member(event_id)));

drop policy if exists "arena_events_select" on "public"."arena_events";
create policy "arena_events_select" on "public"."arena_events" as permissive for select to authenticated using (((created_by = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_event_member(id)));

drop policy if exists "arena_invites_insert_host" on "public"."arena_invites";
create policy "arena_invites_insert_host" on "public"."arena_invites" as permissive for insert to authenticated with check (((created_by = ( SELECT vanta_identity.profile_id() AS uid)) AND is_arena_match_host(match_id)));

drop policy if exists "arena_invites_select" on "public"."arena_invites";
create policy "arena_invites_select" on "public"."arena_invites" as permissive for select to authenticated using (((created_by = ( SELECT vanta_identity.profile_id() AS uid)) OR (redeemed_by = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_match_host(match_id)));

drop policy if exists "arena_match_players_insert_self" on "public"."arena_match_players";
create policy "arena_match_players_insert_self" on "public"."arena_match_players" as permissive for insert to authenticated with check (((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)) AND is_arena_match_host(match_id)));

drop policy if exists "arena_match_players_select" on "public"."arena_match_players";
create policy "arena_match_players_select" on "public"."arena_match_players" as permissive for select to authenticated using (((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_match_host(match_id) OR is_arena_match_participant(match_id) OR is_assigned_athlete(athlete_id)));

drop policy if exists "arena_match_players_update_self" on "public"."arena_match_players";
create policy "arena_match_players_update_self" on "public"."arena_match_players" as permissive for update to authenticated using ((athlete_id = ( SELECT vanta_identity.profile_id() AS uid))) with check ((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)));

drop policy if exists "arena_match_results_select" on "public"."arena_match_results";
create policy "arena_match_results_select" on "public"."arena_match_results" as permissive for select to authenticated using (((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_match_host(match_id) OR is_arena_match_participant(match_id) OR is_assigned_athlete(athlete_id)));

drop policy if exists "arena_matches_insert" on "public"."arena_matches";
create policy "arena_matches_insert" on "public"."arena_matches" as permissive for insert to authenticated with check ((created_by = ( SELECT vanta_identity.profile_id() AS uid)));

drop policy if exists "arena_matches_select" on "public"."arena_matches";
create policy "arena_matches_select" on "public"."arena_matches" as permissive for select to authenticated using (((created_by = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_match_participant(id) OR is_arena_match_assigned_coach(id)));

drop policy if exists "arena_matches_update_host" on "public"."arena_matches";
create policy "arena_matches_update_host" on "public"."arena_matches" as permissive for update to authenticated using ((created_by = ( SELECT vanta_identity.profile_id() AS uid))) with check ((created_by = ( SELECT vanta_identity.profile_id() AS uid)));

drop policy if exists "arena_room_members_select" on "public"."arena_room_members";
create policy "arena_room_members_select" on "public"."arena_room_members" as permissive for select to authenticated using (((athlete_id = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_room_host(room_id) OR is_arena_room_member(room_id)));

drop policy if exists "arena_rooms_select" on "public"."arena_rooms";
create policy "arena_rooms_select" on "public"."arena_rooms" as permissive for select to authenticated using (((created_by = ( SELECT vanta_identity.profile_id() AS uid)) OR is_arena_room_member(id)));

drop policy if exists "athlete_profiles_insert_self" on "public"."athlete_profiles";
create policy "athlete_profiles_insert_self" on "public"."athlete_profiles" as permissive for insert to authenticated with check (((id = vanta_identity.profile_id()) AND (current_user_role() = 'athlete'::user_role)));

drop policy if exists "athlete_profiles_select" on "public"."athlete_profiles";
create policy "athlete_profiles_select" on "public"."athlete_profiles" as permissive for select to authenticated using (((id = vanta_identity.profile_id()) OR is_assigned_athlete(id)));

drop policy if exists "athlete_profiles_update_self" on "public"."athlete_profiles";
create policy "athlete_profiles_update_self" on "public"."athlete_profiles" as permissive for update to authenticated using ((id = vanta_identity.profile_id())) with check ((id = vanta_identity.profile_id()));

drop policy if exists "billing_customers_select_self" on "public"."billing_customers";
create policy "billing_customers_select_self" on "public"."billing_customers" as permissive for select to authenticated using ((profile_id = vanta_identity.profile_id()));

drop policy if exists "challenge_attempts_select" on "public"."challenge_attempts";
create policy "challenge_attempts_select" on "public"."challenge_attempts" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "coach_comments_insert" on "public"."coach_comments";
create policy "coach_comments_insert" on "public"."coach_comments" as permissive for insert to authenticated with check (((coach_id = vanta_identity.profile_id()) AND is_assigned_athlete(athlete_id)));

drop policy if exists "coach_comments_select" on "public"."coach_comments";
create policy "coach_comments_select" on "public"."coach_comments" as permissive for select to authenticated using (((coach_id = vanta_identity.profile_id()) OR (athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "coach_comments_update" on "public"."coach_comments";
create policy "coach_comments_update" on "public"."coach_comments" as permissive for update to authenticated using ((coach_id = vanta_identity.profile_id())) with check ((coach_id = vanta_identity.profile_id()));

drop policy if exists "coach_profiles_insert_self" on "public"."coach_profiles";
create policy "coach_profiles_insert_self" on "public"."coach_profiles" as permissive for insert to authenticated with check (((id = vanta_identity.profile_id()) AND (current_user_role() = 'coach'::user_role)));

drop policy if exists "coach_profiles_select" on "public"."coach_profiles";
create policy "coach_profiles_select" on "public"."coach_profiles" as permissive for select to authenticated using (((id = vanta_identity.profile_id()) OR is_shared_team_coach(id) OR (EXISTS ( SELECT 1
   FROM team_coaches tc
  WHERE ((tc.coach_id = tc.id) AND is_team_athlete(tc.team_id))))));

drop policy if exists "coach_profiles_update_self" on "public"."coach_profiles";
create policy "coach_profiles_update_self" on "public"."coach_profiles" as permissive for update to authenticated using ((id = vanta_identity.profile_id())) with check ((id = vanta_identity.profile_id()));

drop policy if exists "coach_reviews_insert" on "public"."coach_reviews";
create policy "coach_reviews_insert" on "public"."coach_reviews" as permissive for insert to authenticated with check (((coach_id = vanta_identity.profile_id()) AND is_assigned_athlete(athlete_id)));

drop policy if exists "coach_reviews_select" on "public"."coach_reviews";
create policy "coach_reviews_select" on "public"."coach_reviews" as permissive for select to authenticated using (((coach_id = vanta_identity.profile_id()) OR (athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "coach_reviews_update" on "public"."coach_reviews";
create policy "coach_reviews_update" on "public"."coach_reviews" as permissive for update to authenticated using ((coach_id = vanta_identity.profile_id())) with check ((coach_id = vanta_identity.profile_id()));

drop policy if exists "detected_faults_select" on "public"."detected_faults";
create policy "detected_faults_select" on "public"."detected_faults" as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM rep_analyses ra
  WHERE ((ra.id = detected_faults.rep_analysis_id) AND ((ra.athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(ra.athlete_id))))));

drop policy if exists "metric_scores_select" on "public"."metric_scores";
create policy "metric_scores_select" on "public"."metric_scores" as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM rep_analyses ra
  WHERE ((ra.id = metric_scores.rep_analysis_id) AND ((ra.athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(ra.athlete_id))))));

drop policy if exists "missions_insert_coach" on "public"."missions";
create policy "missions_insert_coach" on "public"."missions" as permissive for insert to authenticated with check (((coach_id = vanta_identity.profile_id()) AND (current_user_role() = 'coach'::user_role) AND ((team_id IS NULL) OR is_team_coach(team_id))));

drop policy if exists "missions_insert_self_assign" on "public"."missions";
create policy "missions_insert_self_assign" on "public"."missions" as permissive for insert to authenticated with check (((coach_id = vanta_identity.profile_id()) AND (athlete_id = vanta_identity.profile_id())));

drop policy if exists "missions_select" on "public"."missions";
create policy "missions_select" on "public"."missions" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR (coach_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "missions_update_owner" on "public"."missions";
create policy "missions_update_owner" on "public"."missions" as permissive for update to authenticated using (((coach_id = vanta_identity.profile_id()) OR (athlete_id = vanta_identity.profile_id()))) with check (((coach_id = vanta_identity.profile_id()) OR (athlete_id = vanta_identity.profile_id())));

drop policy if exists "music_tracks_delete_own" on "public"."music_tracks";
create policy "music_tracks_delete_own" on "public"."music_tracks" as permissive for delete to authenticated using (((created_by = vanta_identity.profile_id()) AND (is_app_preset = false)));

drop policy if exists "music_tracks_insert_own" on "public"."music_tracks";
create policy "music_tracks_insert_own" on "public"."music_tracks" as permissive for insert to authenticated with check (((created_by = vanta_identity.profile_id()) AND (is_app_preset = false)));

drop policy if exists "music_tracks_select_authenticated" on "public"."music_tracks";
create policy "music_tracks_select_authenticated" on "public"."music_tracks" as permissive for select to authenticated using (((is_app_preset = true) OR (visibility = 'app'::text) OR (created_by = vanta_identity.profile_id()) OR ((visibility = 'team'::text) AND (created_by IS NOT NULL) AND ((EXISTS ( SELECT 1
   FROM (team_athletes v
     JOIN team_athletes c ON ((c.team_id = v.team_id)))
  WHERE ((v.athlete_id = vanta_identity.profile_id()) AND (c.athlete_id = music_tracks.created_by) AND v.is_active AND c.is_active))) OR (EXISTS ( SELECT 1
   FROM (team_coaches tc
     JOIN team_athletes ta ON ((ta.team_id = tc.team_id)))
  WHERE ((tc.coach_id = vanta_identity.profile_id()) AND tc.is_active AND ta.is_active AND (ta.athlete_id = music_tracks.created_by)))) OR (EXISTS ( SELECT 1
   FROM (team_athletes ta
     JOIN team_coaches tc ON ((tc.team_id = ta.team_id)))
  WHERE ((ta.athlete_id = vanta_identity.profile_id()) AND ta.is_active AND tc.is_active AND (tc.coach_id = music_tracks.created_by))))))));

drop policy if exists "music_tracks_update_own" on "public"."music_tracks";
create policy "music_tracks_update_own" on "public"."music_tracks" as permissive for update to authenticated using (((created_by = vanta_identity.profile_id()) AND (is_app_preset = false))) with check (((created_by = vanta_identity.profile_id()) AND (is_app_preset = false)));

drop policy if exists "pose_frames_delete" on "public"."pose_frames";
create policy "pose_frames_delete" on "public"."pose_frames" as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM rep_captures rc
  WHERE ((rc.id = pose_frames.rep_capture_id) AND ((rc.athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(rc.athlete_id))))));

drop policy if exists "pose_frames_insert" on "public"."pose_frames";
create policy "pose_frames_insert" on "public"."pose_frames" as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM rep_captures rc
  WHERE ((rc.id = pose_frames.rep_capture_id) AND ((rc.athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(rc.athlete_id))))));

drop policy if exists "pose_frames_select" on "public"."pose_frames";
create policy "pose_frames_select" on "public"."pose_frames" as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM rep_captures rc
  WHERE ((rc.id = pose_frames.rep_capture_id) AND ((rc.athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(rc.athlete_id))))));

drop policy if exists "privacy_requests_insert_own" on "public"."privacy_requests";
create policy "privacy_requests_insert_own" on "public"."privacy_requests" as permissive for insert to authenticated with check ((requester_id = vanta_identity.profile_id()));

drop policy if exists "privacy_requests_select_own" on "public"."privacy_requests";
create policy "privacy_requests_select_own" on "public"."privacy_requests" as permissive for select to authenticated using ((requester_id = vanta_identity.profile_id()));

drop policy if exists "profiles_insert_self" on "public"."profiles";
create policy "profiles_insert_self" on "public"."profiles" as permissive for insert to authenticated with check ((id = vanta_identity.profile_id()));

drop policy if exists "profiles_select" on "public"."profiles";
create policy "profiles_select" on "public"."profiles" as permissive for select to authenticated using (((id = vanta_identity.profile_id()) OR is_assigned_athlete(id)));

drop policy if exists "profiles_update_self" on "public"."profiles";
create policy "profiles_update_self" on "public"."profiles" as permissive for update to authenticated using ((id = vanta_identity.profile_id())) with check ((id = vanta_identity.profile_id()));

drop policy if exists "recommended_cues_select" on "public"."recommended_cues";
create policy "recommended_cues_select" on "public"."recommended_cues" as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM rep_analyses ra
  WHERE ((ra.id = recommended_cues.rep_analysis_id) AND ((ra.athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(ra.athlete_id))))));

drop policy if exists "rep_analyses_select" on "public"."rep_analyses";
create policy "rep_analyses_select" on "public"."rep_analyses" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "rep_captures_insert" on "public"."rep_captures";
create policy "rep_captures_insert" on "public"."rep_captures" as permissive for insert to authenticated with check (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "rep_captures_select" on "public"."rep_captures";
create policy "rep_captures_select" on "public"."rep_captures" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "rep_captures_update" on "public"."rep_captures";
create policy "rep_captures_update" on "public"."rep_captures" as permissive for update to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id))) with check (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "session_scores_insert" on "public"."session_scores";
create policy "session_scores_insert" on "public"."session_scores" as permissive for insert to authenticated with check (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "session_scores_select" on "public"."session_scores";
create policy "session_scores_select" on "public"."session_scores" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "session_scores_update" on "public"."session_scores";
create policy "session_scores_update" on "public"."session_scores" as permissive for update to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id))) with check (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "sessions_insert" on "public"."sessions";
create policy "sessions_insert" on "public"."sessions" as permissive for insert to authenticated with check (((athlete_id = vanta_identity.profile_id()) OR ((coach_id = vanta_identity.profile_id()) AND is_assigned_athlete(athlete_id))));

drop policy if exists "sessions_select" on "public"."sessions";
create policy "sessions_select" on "public"."sessions" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR (coach_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "sessions_update" on "public"."sessions";
create policy "sessions_update" on "public"."sessions" as permissive for update to authenticated using (((athlete_id = vanta_identity.profile_id()) OR (coach_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id))) with check (((athlete_id = vanta_identity.profile_id()) OR (coach_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "team_athletes_select" on "public"."team_athletes";
create policy "team_athletes_select" on "public"."team_athletes" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_team_coach(team_id)));

drop policy if exists "team_coaches_select" on "public"."team_coaches";
create policy "team_coaches_select" on "public"."team_coaches" as permissive for select to authenticated using (((coach_id = vanta_identity.profile_id()) OR is_team_coach(team_id) OR is_team_athlete(team_id)));

drop policy if exists "teams_insert_coach" on "public"."teams";
create policy "teams_insert_coach" on "public"."teams" as permissive for insert to authenticated with check (((owner_coach_id = vanta_identity.profile_id()) AND (current_user_role() = 'coach'::user_role)));

drop policy if exists "trend_scores_insert" on "public"."trend_scores";
create policy "trend_scores_insert" on "public"."trend_scores" as permissive for insert to authenticated with check (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "trend_scores_select" on "public"."trend_scores";
create policy "trend_scores_select" on "public"."trend_scores" as permissive for select to authenticated using (((athlete_id = vanta_identity.profile_id()) OR is_assigned_athlete(athlete_id)));

drop policy if exists "music_tracks_storage_delete" on "storage"."objects";
create policy "music_tracks_storage_delete" on "storage"."objects" as permissive for delete to authenticated using (((bucket_id = 'music-tracks'::text) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

drop policy if exists "music_tracks_storage_insert" on "storage"."objects";
create policy "music_tracks_storage_insert" on "storage"."objects" as permissive for insert to authenticated with check (((bucket_id = 'music-tracks'::text) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

drop policy if exists "music_tracks_storage_read" on "storage"."objects";
create policy "music_tracks_storage_read" on "storage"."objects" as permissive for select to authenticated using (((bucket_id = 'music-tracks'::text) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

drop policy if exists "music_tracks_storage_update" on "storage"."objects";
create policy "music_tracks_storage_update" on "storage"."objects" as permissive for update to authenticated using (((bucket_id = 'music-tracks'::text) AND (storage_path_athlete_id(name) = vanta_identity.profile_id()))) with check (((bucket_id = 'music-tracks'::text) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

drop policy if exists "rep_thumbnails_delete" on "storage"."objects";
create policy "rep_thumbnails_delete" on "storage"."objects" as permissive for delete to authenticated using (((bucket_id = 'rep-thumbnails'::text) AND ((storage_path_athlete_id(name) = vanta_identity.profile_id()) OR is_assigned_athlete(storage_path_athlete_id(name)))));

drop policy if exists "rep_thumbnails_insert" on "storage"."objects";
create policy "rep_thumbnails_insert" on "storage"."objects" as permissive for insert to authenticated with check (((bucket_id = 'rep-thumbnails'::text) AND storage_rep_thumbnails_path_valid(name) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

drop policy if exists "rep_thumbnails_read" on "storage"."objects";
create policy "rep_thumbnails_read" on "storage"."objects" as permissive for select to authenticated using (((bucket_id = 'rep-thumbnails'::text) AND (storage_path_athlete_id(name) IS NOT NULL) AND ((storage_path_athlete_id(name) = vanta_identity.profile_id()) OR is_assigned_athlete(storage_path_athlete_id(name)))));

drop policy if exists "rep_thumbnails_update" on "storage"."objects";
create policy "rep_thumbnails_update" on "storage"."objects" as permissive for update to authenticated using (((bucket_id = 'rep-thumbnails'::text) AND storage_rep_thumbnails_path_valid(name) AND (storage_path_athlete_id(name) = vanta_identity.profile_id()))) with check (((bucket_id = 'rep-thumbnails'::text) AND storage_rep_thumbnails_path_valid(name) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

drop policy if exists "rep_videos_delete" on "storage"."objects";
create policy "rep_videos_delete" on "storage"."objects" as permissive for delete to authenticated using (((bucket_id = 'rep-videos'::text) AND ((storage_path_athlete_id(name) = vanta_identity.profile_id()) OR is_assigned_athlete(storage_path_athlete_id(name)))));

drop policy if exists "rep_videos_insert" on "storage"."objects";
create policy "rep_videos_insert" on "storage"."objects" as permissive for insert to authenticated with check (((bucket_id = 'rep-videos'::text) AND storage_rep_videos_path_valid(name) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

drop policy if exists "rep_videos_read" on "storage"."objects";
create policy "rep_videos_read" on "storage"."objects" as permissive for select to authenticated using (((bucket_id = 'rep-videos'::text) AND (storage_path_athlete_id(name) IS NOT NULL) AND ((storage_path_athlete_id(name) = vanta_identity.profile_id()) OR is_assigned_athlete(storage_path_athlete_id(name)))));

drop policy if exists "rep_videos_update" on "storage"."objects";
create policy "rep_videos_update" on "storage"."objects" as permissive for update to authenticated using (((bucket_id = 'rep-videos'::text) AND storage_rep_videos_path_valid(name) AND (storage_path_athlete_id(name) = vanta_identity.profile_id()))) with check (((bucket_id = 'rep-videos'::text) AND storage_rep_videos_path_valid(name) AND (storage_path_athlete_id(name) = vanta_identity.profile_id())));

do $$
begin
  if exists (
    select 1
    from pg_policy policy
    join pg_class relation on relation.oid = policy.polrelid
    join pg_namespace namespace on namespace.oid = relation.relnamespace
    where namespace.nspname in ('public', 'storage')
      and (
        coalesce(pg_get_expr(policy.polqual, policy.polrelid), '') like '%auth.uid()%'
        or coalesce(pg_get_expr(policy.polwithcheck, policy.polrelid), '') like '%auth.uid()%'
      )
  ) then
    raise exception 'auth.uid() remains in a public or storage policy';
  end if;

  if exists (
    select 1
    from pg_proc routine
    join pg_namespace namespace on namespace.oid = routine.pronamespace
    where namespace.nspname = 'public'
      and routine.prokind = 'f'
      and pg_get_functiondef(routine.oid) like '%auth.uid()%'
  ) then
    raise exception 'auth.uid() remains in a public function';
  end if;
end $$;

-- Keep the already-applied role lock. This migration must not restore
-- browser execution of consume_enrollment_invitation or the coach self-insert
-- policy, and the owner trigger from 20261104173740 must still be present.

do $$
begin
  if to_regprocedure('public.consume_enrollment_invitation(uuid, uuid, text)') is not null then
    execute 'revoke all on function public.consume_enrollment_invitation(uuid, uuid, text) from public, anon, authenticated';
    execute 'grant execute on function public.consume_enrollment_invitation(uuid, uuid, text) to service_role';
  end if;
end $$;

-- End-user sessions cannot retarget a profile email onto someone else's invitation.
create or replace function public.protect_profile_email()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_end_user boolean := current_user in ('anon', 'authenticated', 'authenticator');
begin
  if not v_end_user then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.email is distinct from old.email then
    raise exception 'profile email is immutable for this session'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_email on public.profiles;
create trigger protect_profile_email
before update on public.profiles
for each row
execute function public.protect_profile_email();

revoke all on function public.protect_profile_email() from public, anon, authenticated;

-- Administrator grants are service-role only. Clerk metadata cannot call this.
create or replace function vanta_identity.grant_application_role(
  p_profile_id uuid,
  p_role text,
  p_granted_by text
)
returns void
language plpgsql
security definer
set search_path = vanta_identity, public
as $$
begin
  if p_role not in ('athlete', 'coach', 'administrator') then
    raise exception 'role is not grantable' using errcode = '42501';
  end if;
  if p_profile_id is null or not exists (
    select 1 from vanta_identity.clerk_links link
    where link.profile_id = p_profile_id and link.revoked_at is null
  ) then
    raise exception 'clerk link is required' using errcode = '42501';
  end if;

  insert into vanta_identity.role_grants (profile_id, role, granted_by)
  values (p_profile_id, p_role, coalesce(nullif(btrim(p_granted_by), ''), 'service-role'))
  on conflict (profile_id, role) do update
  set revoked_at = null,
      granted_by = excluded.granted_by,
      granted_at = timezone('utc', now());

  update public.profiles
  set role = case p_role when 'administrator' then 'admin'::public.user_role else p_role::public.user_role end
  where id = p_profile_id;
end;
$$;

revoke all on function vanta_identity.grant_application_role(uuid, text, text)
  from public, anon, authenticated;
grant execute on function vanta_identity.grant_application_role(uuid, text, text)
  to service_role;

do $$
begin
  if to_regclass('public.teams') is not null
     and not exists (
       select 1 from pg_trigger
       where not tgisinternal and tgname = 'protect_team_owner'
         and tgrelid = 'public.teams'::regclass
     ) then
    raise exception 'protect_team_owner trigger is missing';
  end if;

  if to_regclass('public.team_coaches') is not null
     and exists (
       select 1 from pg_policy
       where polrelid = 'public.team_coaches'::regclass
         and polname = 'team_coaches_insert_team_coach'
     ) then
    raise exception 'team coach self-insert policy was recreated';
  end if;
end $$;
