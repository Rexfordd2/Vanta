-- Prompt 5 — local party rooms (Score Attack + Head to Head).
-- Additive. Scores persist on arena_match_results via existing finalize RPC.
-- Realtime publication is optional; gameplay does not depend on it.

-- ─── Enums ───────────────────────────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_room_format' and n.nspname = 'public'
  ) then
    create type public.arena_room_format as enum (
      'score_attack',
      'head_to_head'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_room_status' and n.nspname = 'public'
  ) then
    create type public.arena_room_status as enum (
      'lobby',
      'live',
      'complete',
      'cancelled'
    );
  end if;
end $$;

-- ─── Tables ──────────────────────────────────────────────────────────────────

create table if not exists public.arena_rooms (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id) on delete restrict,
  code_hash text not null,
  format public.arena_room_format not null,
  status public.arena_room_status not null default 'lobby',
  game_slug text not null,
  capacity integer not null,
  attempts_per_player integer not null default 1,
  match_id uuid references public.arena_matches (id) on delete set null,
  current_turn_athlete_id uuid references public.athlete_profiles (id) on delete set null,
  rules_snapshot jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_rooms_code_hash_len check (char_length(code_hash) = 64),
  constraint arena_rooms_game_slug_len check (char_length(game_slug) between 1 and 80),
  constraint arena_rooms_attempts_one check (attempts_per_player = 1),
  constraint arena_rooms_capacity_bounds check (
    (format = 'head_to_head' and capacity = 2)
    or (format = 'score_attack' and capacity between 2 and 12)
  ),
  constraint arena_rooms_complete_timestamp check (
    status <> 'complete' or completed_at is not null
  ),
  constraint arena_rooms_rules_snapshot_object check (
    jsonb_typeof(rules_snapshot) = 'object'
    and not (rules_snapshot ? 'video_url')
    and not (rules_snapshot ? 'videoUrl')
    and not (rules_snapshot ? 'full_name')
    and not (rules_snapshot ? 'fullName')
    and not (rules_snapshot ? 'email')
    and not (rules_snapshot ? 'storage_path')
  )
);

comment on table public.arena_rooms is
  'Same-gym party rooms. Join codes stored as hashes only. Scores live on arena_match_results.';

create unique index if not exists arena_rooms_code_hash_uidx
  on public.arena_rooms (code_hash);

create index if not exists arena_rooms_created_by_created_at_idx
  on public.arena_rooms (created_by, created_at desc);

create index if not exists arena_rooms_status_idx
  on public.arena_rooms (status, created_at desc);

create table if not exists public.arena_room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.arena_rooms (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  seed_order integer not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_room_members_unique unique (room_id, athlete_id),
  constraint arena_room_members_seed_positive check (seed_order >= 1)
);

comment on table public.arena_room_members is
  'Party roster. No scores, names, or video fields. Isolation by room membership.';

create index if not exists arena_room_members_athlete_id_idx
  on public.arena_room_members (athlete_id, created_at desc);

create index if not exists arena_room_members_room_seed_idx
  on public.arena_room_members (room_id, seed_order);

alter table public.arena_matches
  drop constraint if exists arena_matches_room_id_fkey;

alter table public.arena_matches
  add constraint arena_matches_room_id_fkey
  foreign key (room_id) references public.arena_rooms (id) on delete set null;

drop trigger if exists set_arena_rooms_updated_at on public.arena_rooms;
create trigger set_arena_rooms_updated_at
before update on public.arena_rooms
for each row execute function public.set_updated_at();

drop trigger if exists set_arena_room_members_updated_at on public.arena_room_members;
create trigger set_arena_room_members_updated_at
before update on public.arena_room_members
for each row execute function public.set_updated_at();

-- ─── Helpers ─────────────────────────────────────────────────────────────────

create or replace function public.is_arena_room_host(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.arena_rooms r
    where r.id = p_room_id
      and r.created_by = (select auth.uid())
  )
$$;

create or replace function public.is_arena_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.arena_room_members m
    where m.room_id = p_room_id
      and m.athlete_id = (select auth.uid())
  )
$$;

-- ─── RLS ─────────────────────────────────────────────────────────────────────

alter table public.arena_rooms enable row level security;
alter table public.arena_room_members enable row level security;

drop policy if exists arena_rooms_select on public.arena_rooms;
create policy arena_rooms_select
on public.arena_rooms
for select
to authenticated
using (
  created_by = (select auth.uid())
  or public.is_arena_room_member(id)
);

drop policy if exists arena_room_members_select on public.arena_room_members;
create policy arena_room_members_select
on public.arena_room_members
for select
to authenticated
using (
  athlete_id = (select auth.uid())
  or public.is_arena_room_host(room_id)
  or public.is_arena_room_member(room_id)
);

revoke all on table public.arena_rooms from anon, authenticated;
grant select on table public.arena_rooms to authenticated;

revoke all on table public.arena_room_members from anon, authenticated;
grant select on table public.arena_room_members to authenticated;

-- ─── Display projection (labels + scores only) ───────────────────────────────

create or replace function public.arena_room_display(p_room_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

comment on function public.arena_room_display(uuid) is
  'Spectator projection: game, current athlete label, score, leaderboard, next, record. No PII or video.';

-- ─── Room RPCs ───────────────────────────────────────────────────────────────

create or replace function public.arena_preview_room(p_code_hash text)
returns table (
  room_id uuid,
  game_slug text,
  format public.arena_room_format,
  status public.arena_room_status,
  capacity integer,
  member_count integer,
  host_label text,
  rules_snapshot jsonb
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
    r.id,
    r.game_slug,
    r.format,
    r.status,
    r.capacity,
    (
      select count(*)::integer
      from public.arena_room_members m
      where m.room_id = r.id
    ),
    public.arena_display_label(r.created_by),
    r.rules_snapshot
  from public.arena_rooms r
  where r.code_hash = v_hash
  limit 1;
end;
$$;

comment on function public.arena_preview_room(text) is
  'Hash-gated lobby card. Display label + format only. Never video URLs or legal names.';

create or replace function public.arena_create_room(
  p_code_hash text,
  p_format public.arena_room_format,
  p_game_slug text,
  p_capacity integer,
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
  v_capacity integer := p_capacity;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = '28000';
  end if;
  if char_length(v_hash) <> 64 then
    raise exception 'invalid room code' using errcode = '22023';
  end if;
  if p_game_slug is distinct from 'just-lift' then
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
$$;

create or replace function public.arena_join_room(p_code_hash text)
returns table (result text, room_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_start_room(p_room_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_rotate_room_code(
  p_room_id uuid,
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
$$;

create or replace function public.arena_leave_room(p_room_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_cancel_room(p_room_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_sync_room_after_score(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.arena_rooms%rowtype;
  v_next uuid;
begin
  select * into v_room from public.arena_rooms where id = p_room_id for update;
  if not found or v_room.status <> 'live' or v_room.match_id is null then
    return;
  end if;

  select m.athlete_id
  into v_next
  from public.arena_room_members m
  where m.room_id = p_room_id
    and not exists (
      select 1
      from public.arena_match_results r
      where r.match_id = v_room.match_id
        and r.athlete_id = m.athlete_id
    )
  order by m.seed_order
  limit 1;

  if v_next is null then
    update public.arena_rooms
    set
      status = 'complete',
      current_turn_athlete_id = null,
      completed_at = timezone('utc', now())
    where id = p_room_id
      and status = 'live';
  else
    update public.arena_rooms
    set current_turn_athlete_id = v_next
    where id = p_room_id
      and status = 'live';
  end if;
end;
$$;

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
  v_attempt public.challenge_attempts%rowtype;
  v_score numeric := p_score;
  v_class public.arena_measurement_class := p_measurement_class;
  v_row public.arena_match_results%rowtype;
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
    set status = 'complete'
    where id = p_match_id
      and status = 'active';
  end if;

  if v_match.room_id is not null then
    perform public.arena_sync_room_after_score(v_match.room_id);
  end if;

  return v_row;
end;
$$;

-- Optional Realtime. Gameplay still works if publication is missing.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table only public.arena_rooms;
    exception
      when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table only public.arena_room_members;
    exception
      when duplicate_object then null;
    end;
  end if;
end $$;

revoke all on function public.is_arena_room_host(uuid) from public, anon;
grant execute on function public.is_arena_room_host(uuid) to authenticated;

revoke all on function public.is_arena_room_member(uuid) from public, anon;
grant execute on function public.is_arena_room_member(uuid) to authenticated;

revoke all on function public.arena_preview_room(text) from public;
grant execute on function public.arena_preview_room(text) to anon, authenticated;

revoke all on function public.arena_create_room(
  text, public.arena_room_format, text, integer, jsonb
) from public, anon;
grant execute on function public.arena_create_room(
  text, public.arena_room_format, text, integer, jsonb
) to authenticated;

revoke all on function public.arena_join_room(text) from public, anon;
grant execute on function public.arena_join_room(text) to authenticated;

revoke all on function public.arena_start_room(uuid) from public, anon;
grant execute on function public.arena_start_room(uuid) to authenticated;

revoke all on function public.arena_rotate_room_code(uuid, text) from public, anon;
grant execute on function public.arena_rotate_room_code(uuid, text) to authenticated;

revoke all on function public.arena_leave_room(uuid) from public, anon;
grant execute on function public.arena_leave_room(uuid) to authenticated;

revoke all on function public.arena_cancel_room(uuid) from public, anon;
grant execute on function public.arena_cancel_room(uuid) to authenticated;

revoke all on function public.arena_sync_room_after_score(uuid) from public, anon;

revoke all on function public.arena_room_display(uuid) from public, anon;
grant execute on function public.arena_room_display(uuid) to authenticated;
