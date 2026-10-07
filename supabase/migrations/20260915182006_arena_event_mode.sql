-- Prompt 8 — rented-gym Event Mode (open leaderboard + qualifier/final).
-- Additive. Scores stay on arena_match_results. Hosts cannot rewrite canonical scores.
-- Optional Realtime; polling remains the source of truth.

-- ─── Enums ───────────────────────────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_event_format' and n.nspname = 'public'
  ) then
    create type public.arena_event_format as enum (
      'open_leaderboard',
      'qualifier_final'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_event_status' and n.nspname = 'public'
  ) then
    create type public.arena_event_status as enum (
      'lobby',
      'live',
      'final',
      'complete',
      'cancelled'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_event_member_status' and n.nspname = 'public'
  ) then
    create type public.arena_event_member_status as enum (
      'joined',
      'flagged',
      'disqualified',
      'withdrawn'
    );
  end if;
end $$;

-- ─── Tables ──────────────────────────────────────────────────────────────────

create table if not exists public.arena_events (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id) on delete restrict,
  code_hash text not null,
  name text not null,
  location_label text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  format public.arena_event_format not null,
  status public.arena_event_status not null default 'lobby',
  games_offered text[] not null,
  current_game_slug text,
  capacity integer not null,
  finalist_count integer not null default 4,
  generic_display boolean not null default false,
  venue_audio_cues boolean not null default false,
  sponsor_label text,
  current_match_id uuid references public.arena_matches (id) on delete set null,
  qualifier_match_id uuid references public.arena_matches (id) on delete set null,
  final_match_id uuid references public.arena_matches (id) on delete set null,
  current_turn_athlete_id uuid references public.athlete_profiles (id) on delete set null,
  rules_snapshot jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_events_code_hash_len check (char_length(code_hash) = 64),
  constraint arena_events_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint arena_events_location_len check (char_length(btrim(location_label)) between 1 and 80),
  constraint arena_events_window check (ends_at > starts_at),
  constraint arena_events_capacity_bounds check (capacity between 2 and 48),
  constraint arena_events_finalists_bounds check (finalist_count between 2 and 8),
  constraint arena_events_games_len check (
    cardinality(games_offered) between 1 and 8
  ),
  constraint arena_events_sponsor_len check (
    sponsor_label is null or char_length(btrim(sponsor_label)) between 1 and 40
  ),
  constraint arena_events_complete_timestamp check (
    status <> 'complete' or completed_at is not null
  ),
  constraint arena_events_no_prize check (
    not (rules_snapshot ? 'prize')
    and not (rules_snapshot ? 'cash')
    and not (rules_snapshot ? 'payout')
    and not (rules_snapshot ? 'wager')
  ),
  constraint arena_events_rules_snapshot_object check (
    jsonb_typeof(rules_snapshot) = 'object'
    and not (rules_snapshot ? 'video_url')
    and not (rules_snapshot ? 'videoUrl')
    and not (rules_snapshot ? 'full_name')
    and not (rules_snapshot ? 'fullName')
    and not (rules_snapshot ? 'email')
    and not (rules_snapshot ? 'storage_path')
  )
);

comment on table public.arena_events is
  'Temporary rented-gym Arena events. Join codes hashed. No cash prizes. Scores live on arena_match_results.';

create unique index if not exists arena_events_code_hash_uidx
  on public.arena_events (code_hash);

create index if not exists arena_events_created_by_created_at_idx
  on public.arena_events (created_by, created_at desc);

create index if not exists arena_events_status_idx
  on public.arena_events (status, starts_at desc);

create table if not exists public.arena_event_members (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.arena_events (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  seed_order integer not null,
  member_status public.arena_event_member_status not null default 'joined',
  is_finalist boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_event_members_unique unique (event_id, athlete_id),
  constraint arena_event_members_seed_positive check (seed_order >= 1)
);

comment on table public.arena_event_members is
  'Event roster. No scores, legal names, or video fields.';

create index if not exists arena_event_members_athlete_id_idx
  on public.arena_event_members (athlete_id, created_at desc);

create index if not exists arena_event_members_event_seed_idx
  on public.arena_event_members (event_id, seed_order);

create table if not exists public.arena_event_flags (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.arena_events (id) on delete cascade,
  result_id uuid references public.arena_match_results (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  kind text not null,
  reason text not null,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  constraint arena_event_flags_kind check (kind in ('flagged', 'disqualified')),
  constraint arena_event_flags_reason_len check (char_length(btrim(reason)) between 3 and 240)
);

comment on table public.arena_event_flags is
  'Explicit host flags/DQs. Never stores a replacement score.';

create unique index if not exists arena_event_flags_result_kind_uidx
  on public.arena_event_flags (event_id, result_id, kind)
  where result_id is not null;

create table if not exists public.arena_event_actions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.arena_events (id) on delete cascade,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  action text not null,
  target_athlete_id uuid references public.athlete_profiles (id) on delete set null,
  target_result_id uuid references public.arena_match_results (id) on delete set null,
  reason text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  constraint arena_event_actions_known check (
    action in (
      'start_game',
      'close_game',
      'flag_attempt',
      'disqualify',
      'advance_finalists',
      'end_event',
      'cancel',
      'set_audio'
    )
  ),
  constraint arena_event_actions_no_rewrite check (
    action not in ('rewrite', 'set_score', 'correct_score', 'override_score', 'edit_score')
    and not (payload ? 'new_score')
    and not (payload ? 'replacement_score')
    and not (payload ? 'score')
  )
);

comment on table public.arena_event_actions is
  'Auditable host actions. Flag/DQ only — never a silent score rewrite.';

create index if not exists arena_event_actions_event_created_idx
  on public.arena_event_actions (event_id, created_at desc);

alter table public.arena_matches
  drop constraint if exists arena_matches_event_id_fkey;

alter table public.arena_matches
  add constraint arena_matches_event_id_fkey
  foreign key (event_id) references public.arena_events (id) on delete set null;

drop trigger if exists set_arena_events_updated_at on public.arena_events;
create trigger set_arena_events_updated_at
before update on public.arena_events
for each row execute function public.set_updated_at();

drop trigger if exists set_arena_event_members_updated_at on public.arena_event_members;
create trigger set_arena_event_members_updated_at
before update on public.arena_event_members
for each row execute function public.set_updated_at();

-- ─── Helpers ─────────────────────────────────────────────────────────────────

create or replace function public.is_arena_event_host(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.arena_events e
    where e.id = p_event_id
      and e.created_by = (select auth.uid())
  )
$$;

create or replace function public.is_arena_event_member(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.arena_event_members m
    where m.event_id = p_event_id
      and m.athlete_id = (select auth.uid())
  )
$$;

create or replace function public.arena_event_member_label(
  p_event_id uuid,
  p_athlete_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_generic boolean;
  v_seed integer;
begin
  select generic_display into v_generic
  from public.arena_events
  where id = p_event_id;
  if coalesce(v_generic, false) then
    select seed_order into v_seed
    from public.arena_event_members
    where event_id = p_event_id
      and athlete_id = p_athlete_id;
    return 'Athlete ' || coalesce(v_seed::text, '');
  end if;
  return public.arena_display_label(p_athlete_id);
end;
$$;

-- ─── RLS ─────────────────────────────────────────────────────────────────────

alter table public.arena_events enable row level security;
alter table public.arena_event_members enable row level security;
alter table public.arena_event_flags enable row level security;
alter table public.arena_event_actions enable row level security;

drop policy if exists arena_events_select on public.arena_events;
create policy arena_events_select
on public.arena_events
for select
to authenticated
using (
  created_by = (select auth.uid())
  or public.is_arena_event_member(id)
);

drop policy if exists arena_event_members_select on public.arena_event_members;
create policy arena_event_members_select
on public.arena_event_members
for select
to authenticated
using (
  athlete_id = (select auth.uid())
  or public.is_arena_event_host(event_id)
  or public.is_arena_event_member(event_id)
);

drop policy if exists arena_event_flags_select on public.arena_event_flags;
create policy arena_event_flags_select
on public.arena_event_flags
for select
to authenticated
using (
  public.is_arena_event_host(event_id)
  or public.is_arena_event_member(event_id)
);

drop policy if exists arena_event_actions_select on public.arena_event_actions;
create policy arena_event_actions_select
on public.arena_event_actions
for select
to authenticated
using (public.is_arena_event_host(event_id));

revoke all on table public.arena_events from anon, authenticated;
grant select on table public.arena_events to authenticated;

revoke all on table public.arena_event_members from anon, authenticated;
grant select on table public.arena_event_members to authenticated;

revoke all on table public.arena_event_flags from anon, authenticated;
grant select on table public.arena_event_flags to authenticated;

revoke all on table public.arena_event_actions from anon, authenticated;
grant select on table public.arena_event_actions to authenticated;

-- ─── Preview / create / join ─────────────────────────────────────────────────

create or replace function public.arena_preview_event(p_code_hash text)
returns table (
  event_id uuid,
  name text,
  location_label text,
  format public.arena_event_format,
  status public.arena_event_status,
  capacity integer,
  member_count integer,
  starts_at timestamptz,
  ends_at timestamptz,
  host_label text,
  games_offered text[]
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
begin
  if char_length(v_hash) <> 64 then
    return;
  end if;

  return query
  select
    e.id,
    e.name,
    e.location_label,
    e.format,
    e.status,
    e.capacity,
    (
      select count(*)::integer
      from public.arena_event_members m
      where m.event_id = e.id
    ),
    e.starts_at,
    e.ends_at,
    public.arena_display_label(e.created_by),
    e.games_offered
  from public.arena_events e
  where e.code_hash = v_hash
  limit 1;
end;
$$;

comment on function public.arena_preview_event(text) is
  'Hash-gated event card. Name, location, format. Never video URLs, legal names, or prizes.';

create or replace function public.arena_create_event(
  p_code_hash text,
  p_name text,
  p_location_label text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_format public.arena_event_format,
  p_games text[],
  p_capacity integer,
  p_finalist_count integer,
  p_generic_display boolean,
  p_sponsor_label text,
  p_venue_audio_cues boolean,
  p_rules_snapshot jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_join_event(p_code_hash text)
returns table (result text, event_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_log_event_action(
  p_event_id uuid,
  p_action text,
  p_target_athlete_id uuid default null,
  p_target_result_id uuid default null,
  p_reason text default null,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.arena_event_actions (
    event_id, actor_id, action, target_athlete_id, target_result_id, reason, payload
  )
  values (
    p_event_id,
    auth.uid(),
    p_action,
    p_target_athlete_id,
    p_target_result_id,
    p_reason,
    coalesce(p_payload, '{}'::jsonb)
  );
end;
$$;

create or replace function public.arena_rotate_event_code(
  p_event_id uuid,
  p_code_hash text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_leave_event(p_event_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_cancel_event(p_event_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_set_event_audio(
  p_event_id uuid,
  p_enabled boolean
)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return 'unauthenticated';
  end if;
  if not public.is_arena_event_host(p_event_id) then
    return 'forbidden';
  end if;
  update public.arena_events
  set venue_audio_cues = coalesce(p_enabled, false)
  where id = p_event_id
    and created_by = auth.uid()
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
$$;

create or replace function public.arena_sync_event_after_score(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.arena_events%rowtype;
  v_next uuid;
begin
  select * into v_event from public.arena_events where id = p_event_id for update;
  if not found or v_event.current_match_id is null then
    return;
  end if;

  select m.athlete_id into v_next
  from public.arena_event_members m
  where m.event_id = p_event_id
    and m.member_status = 'joined'
    and (
      v_event.status <> 'final'
      or m.is_finalist
    )
    and not exists (
      select 1
      from public.arena_match_results r
      where r.match_id = v_event.current_match_id
        and r.athlete_id = m.athlete_id
    )
  order by m.seed_order
  limit 1;

  update public.arena_events
  set current_turn_athlete_id = v_next
  where id = p_event_id;
end;
$$;

create or replace function public.arena_start_event_game(
  p_event_id uuid,
  p_game_slug text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_close_event_game(p_event_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.arena_events%rowtype;
begin
  if auth.uid() is null then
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
$$;

create or replace function public.arena_flag_event_result(
  p_event_id uuid,
  p_result_id uuid,
  p_kind text,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.arena_match_results%rowtype;
  v_kind text := lower(btrim(coalesce(p_kind, '')));
begin
  if auth.uid() is null then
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
      p_event_id, p_result_id, v_result.athlete_id, v_kind, btrim(p_reason), auth.uid()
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
$$;

create or replace function public.arena_advance_finalists(p_event_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.arena_events%rowtype;
  v_take integer;
  v_count integer := 0;
begin
  if auth.uid() is null then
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
$$;

create or replace function public.arena_end_event(p_event_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.arena_events%rowtype;
begin
  if auth.uid() is null then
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
$$;

create or replace function public.arena_event_display(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

comment on function public.arena_event_display(uuid) is
  'Spectator projection: event name, game, current athlete label, score, board, next, record, optional sponsor. No PII or video.';

-- Hook score finalize to advance the event queue without rewriting scores.
create or replace function public.arena_finalize_match_result(
  p_match_id uuid,
  p_challenge_attempt_id uuid,
  p_rep_analysis_id uuid,
  p_score numeric,
  p_measurement_class public.arena_measurement_class,
  p_scoring_version text,
  p_rules_version text,
  p_comparable_key text
)
returns public.arena_match_results
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.arena_matches%rowtype;
  v_row public.arena_match_results%rowtype;
  v_attempt public.challenge_attempts%rowtype;
  v_class public.arena_measurement_class := p_measurement_class;
  v_score numeric := p_score;
  v_joined integer;
  v_scored integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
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

  if v_class = 'unavailable' or v_score is null or v_score < 0 then
    v_score := null;
    if v_class is null then
      v_class := 'unavailable';
    end if;
    if v_score is null and v_class <> 'unavailable' and v_class <> 'manual' then
      v_class := 'unavailable';
    end if;
  end if;

  if v_class = 'unavailable' then
    v_score := null;
  end if;

  if p_challenge_attempt_id is not null then
    select * into v_attempt
    from public.challenge_attempts a
    where a.id = p_challenge_attempt_id;
    if not found or v_attempt.athlete_id is distinct from v_uid then
      raise exception 'challenge attempt is not owned by the participant'
        using errcode = '42501';
    end if;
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
    comparable_key
  )
  values (
    p_match_id,
    v_uid,
    p_challenge_attempt_id,
    p_rep_analysis_id,
    v_score,
    v_class,
    p_scoring_version,
    p_rules_version,
    p_comparable_key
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

  if v_joined >= 2 and v_joined = v_scored and v_match.status = 'active' then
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
$$;

do $$
begin
  -- Optional Realtime. Gameplay still works if publication is missing.
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table only public.arena_events;
    exception
      when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table only public.arena_event_members;
    exception
      when duplicate_object then null;
    end;
  end if;
end $$;

comment on column public.arena_events.venue_audio_cues is
  'Venue-safe toggle. Off by default so a DJ, lighting, and announcer can run the room.';

revoke all on function public.is_arena_event_host(uuid) from public, anon;
grant execute on function public.is_arena_event_host(uuid) to authenticated;

revoke all on function public.is_arena_event_member(uuid) from public, anon;
grant execute on function public.is_arena_event_member(uuid) to authenticated;

revoke all on function public.arena_event_member_label(uuid, uuid) from public, anon;
grant execute on function public.arena_event_member_label(uuid, uuid) to authenticated;

revoke all on function public.arena_preview_event(text) from public;
grant execute on function public.arena_preview_event(text) to anon, authenticated;

revoke all on function public.arena_create_event(
  text, text, text, timestamptz, timestamptz, public.arena_event_format, text[], integer, integer, boolean, text, boolean, jsonb
) from public, anon;
grant execute on function public.arena_create_event(
  text, text, text, timestamptz, timestamptz, public.arena_event_format, text[], integer, integer, boolean, text, boolean, jsonb
) to authenticated;

revoke all on function public.arena_join_event(text) from public, anon;
grant execute on function public.arena_join_event(text) to authenticated;

revoke all on function public.arena_rotate_event_code(uuid, text) from public, anon;
grant execute on function public.arena_rotate_event_code(uuid, text) to authenticated;

revoke all on function public.arena_leave_event(uuid) from public, anon;
grant execute on function public.arena_leave_event(uuid) to authenticated;

revoke all on function public.arena_cancel_event(uuid) from public, anon;
grant execute on function public.arena_cancel_event(uuid) to authenticated;

revoke all on function public.arena_set_event_audio(uuid, boolean) from public, anon;
grant execute on function public.arena_set_event_audio(uuid, boolean) to authenticated;

revoke all on function public.arena_start_event_game(uuid, text) from public, anon;
grant execute on function public.arena_start_event_game(uuid, text) to authenticated;

revoke all on function public.arena_close_event_game(uuid) from public, anon;
grant execute on function public.arena_close_event_game(uuid) to authenticated;

revoke all on function public.arena_flag_event_result(uuid, uuid, text, text) from public, anon;
grant execute on function public.arena_flag_event_result(uuid, uuid, text, text) to authenticated;

revoke all on function public.arena_advance_finalists(uuid) from public, anon;
grant execute on function public.arena_advance_finalists(uuid) to authenticated;

revoke all on function public.arena_end_event(uuid) from public, anon;
grant execute on function public.arena_end_event(uuid) to authenticated;

revoke all on function public.arena_sync_event_after_score(uuid) from public, anon;
revoke all on function public.arena_log_event_action(uuid, text, uuid, uuid, text, jsonb) from public, anon;

revoke all on function public.arena_event_display(uuid) from public, anon;
grant execute on function public.arena_event_display(uuid) to authenticated;

