-- Prompt 6: first Arena game pack.
-- Allow live pack slugs in party rooms and rank on-device React timing
-- as local_device, never as camera or typed-in manual.

do $$
begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'arena_measurement_class'
      and e.enumlabel = 'local_device'
  ) then
    alter type public.arena_measurement_class add value 'local_device';
  end if;
end $$;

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
  if p_game_slug not in (
    'just-lift',
    'perfect-rep',
    'flight',
    'launch',
    'react',
    'beat-drop'
  ) then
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
