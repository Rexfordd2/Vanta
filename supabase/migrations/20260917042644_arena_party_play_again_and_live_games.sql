-- Phase 4 closeout: Party rooms stay orchestration over the trusted match engine.
-- Play Again creates a NEW room. Host may complete a live room (remaining = DNF).
-- Party game allowlist is React + Just Lift only.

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
$$;

create or replace function public.arena_play_again(
  p_room_id uuid,
  p_code_hash text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

comment on function public.arena_play_again(uuid, text) is
  'Creates a NEW lobby from a completed party room. Original room and scores stay immutable.';

create or replace function public.arena_host_complete_room(p_room_id uuid)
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
$$;

comment on function public.arena_host_complete_room(uuid) is
  'Host ends a live room. Unscored athletes remain DNF. No invented scores.';

revoke all on function public.arena_create_room(
  text, public.arena_room_format, text, integer, jsonb
) from public, anon;
grant execute on function public.arena_create_room(
  text, public.arena_room_format, text, integer, jsonb
) to authenticated;

revoke all on function public.arena_play_again(uuid, text) from public, anon;
grant execute on function public.arena_play_again(uuid, text) to authenticated;

revoke all on function public.arena_host_complete_room(uuid) from public, anon;
grant execute on function public.arena_host_complete_room(uuid) to authenticated;
