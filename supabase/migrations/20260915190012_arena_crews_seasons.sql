-- Prompt 9 — lightweight Crews + Seasons.
-- Additive. Scores stay on arena_match_results. No fantasy, gambling, or battle pass.

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_crew_status' and n.nspname = 'public'
  ) then
    create type public.arena_crew_status as enum ('active', 'disbanded');
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_crew_member_status' and n.nspname = 'public'
  ) then
    create type public.arena_crew_member_status as enum ('joined', 'left');
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_season_status' and n.nspname = 'public'
  ) then
    create type public.arena_season_status as enum ('upcoming', 'active', 'complete');
  end if;
end $$;

create table if not exists public.arena_crews (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id) on delete restrict,
  code_hash text not null,
  name text not null,
  status public.arena_crew_status not null default 'active',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_crews_code_hash_len check (char_length(code_hash) = 64),
  constraint arena_crews_name_len check (char_length(btrim(name)) between 1 and 40)
);

comment on table public.arena_crews is
  'Lightweight Arena crews. Max 8. No organizations, fantasy, or payouts.';

create unique index if not exists arena_crews_code_hash_uidx
  on public.arena_crews (code_hash);

create index if not exists arena_crews_created_by_idx
  on public.arena_crews (created_by, created_at desc);

create table if not exists public.arena_crew_members (
  id uuid primary key default gen_random_uuid(),
  crew_id uuid not null references public.arena_crews (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  seed_order integer not null,
  member_status public.arena_crew_member_status not null default 'joined',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_crew_members_unique unique (crew_id, athlete_id),
  constraint arena_crew_members_seed_positive check (seed_order >= 1)
);

comment on table public.arena_crew_members is
  'Crew roster. One active crew per athlete. No scores stored here.';

create unique index if not exists arena_crew_members_one_active_uidx
  on public.arena_crew_members (athlete_id)
  where member_status = 'joined';

create index if not exists arena_crew_members_crew_seed_idx
  on public.arena_crew_members (crew_id, seed_order);

create table if not exists public.arena_seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  eligible_games text[] not null,
  status public.arena_season_status not null default 'active',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_seasons_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint arena_seasons_window check (ends_at > starts_at),
  constraint arena_seasons_games_len check (cardinality(eligible_games) between 1 and 8),
  constraint arena_seasons_no_fantasy check (
    not (name ilike '%battle pass%')
    and not (name ilike '%fantasy%')
  )
);

comment on table public.arena_seasons is
  'Arena seasons. Individual and crew standings from real competition only.';

create index if not exists arena_seasons_status_window_idx
  on public.arena_seasons (status, starts_at desc);

create table if not exists public.arena_achievements (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  season_id uuid references public.arena_seasons (id) on delete set null,
  achievement_type text not null,
  title text not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint arena_achievements_known check (
    achievement_type in (
      'first_win',
      'five_wins',
      'new_pr',
      'three_week_streak',
      'event_champion',
      'crew_champion',
      'most_improved'
    )
  ),
  constraint arena_achievements_no_grind check (
    achievement_type not in ('xp', 'battle_pass', 'loot', 'wager')
  )
);

comment on table public.arena_achievements is
  'Athletic Arena achievements. No battle pass, XP, or gambling.';

create unique index if not exists arena_achievements_lifetime_uidx
  on public.arena_achievements (athlete_id, achievement_type)
  where season_id is null;

create unique index if not exists arena_achievements_season_uidx
  on public.arena_achievements (athlete_id, achievement_type, season_id)
  where season_id is not null;

create index if not exists arena_achievements_athlete_idx
  on public.arena_achievements (athlete_id, created_at desc);

drop trigger if exists set_arena_crews_updated_at on public.arena_crews;
create trigger set_arena_crews_updated_at
before update on public.arena_crews
for each row execute function public.set_updated_at();

drop trigger if exists set_arena_crew_members_updated_at on public.arena_crew_members;
create trigger set_arena_crew_members_updated_at
before update on public.arena_crew_members
for each row execute function public.set_updated_at();

drop trigger if exists set_arena_seasons_updated_at on public.arena_seasons;
create trigger set_arena_seasons_updated_at
before update on public.arena_seasons
for each row execute function public.set_updated_at();

create or replace function public.is_arena_crew_host(p_crew_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.arena_crews c
    where c.id = p_crew_id
      and c.created_by = (select auth.uid())
  )
$$;

create or replace function public.is_arena_crew_member(p_crew_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.arena_crew_members m
    where m.crew_id = p_crew_id
      and m.athlete_id = (select auth.uid())
      and m.member_status = 'joined'
  )
$$;

alter table public.arena_crews enable row level security;
alter table public.arena_crew_members enable row level security;
alter table public.arena_seasons enable row level security;
alter table public.arena_achievements enable row level security;

drop policy if exists arena_crews_select on public.arena_crews;
create policy arena_crews_select
on public.arena_crews
for select
to authenticated
using (
  created_by = (select auth.uid())
  or public.is_arena_crew_member(id)
);

drop policy if exists arena_crew_members_select on public.arena_crew_members;
create policy arena_crew_members_select
on public.arena_crew_members
for select
to authenticated
using (
  athlete_id = (select auth.uid())
  or public.is_arena_crew_host(crew_id)
  or public.is_arena_crew_member(crew_id)
);

drop policy if exists arena_seasons_select on public.arena_seasons;
create policy arena_seasons_select
on public.arena_seasons
for select
to authenticated
using (true);

drop policy if exists arena_achievements_select on public.arena_achievements;
create policy arena_achievements_select
on public.arena_achievements
for select
to authenticated
using (athlete_id = (select auth.uid()));

revoke all on table public.arena_crews from anon, authenticated;
grant select on table public.arena_crews to authenticated;

revoke all on table public.arena_crew_members from anon, authenticated;
grant select on table public.arena_crew_members to authenticated;

revoke all on table public.arena_seasons from anon, authenticated;
grant select on table public.arena_seasons to authenticated;

revoke all on table public.arena_achievements from anon, authenticated;
grant select on table public.arena_achievements to authenticated;

create or replace function public.arena_preview_crew(p_code_hash text)
returns table (
  crew_id uuid,
  name text,
  status public.arena_crew_status,
  capacity integer,
  member_count integer,
  host_label text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hash text := lower(btrim(coalesce(p_code_hash, '')));
  v_crew public.arena_crews%rowtype;
  v_count integer;
begin
  if char_length(v_hash) <> 64 then
    return;
  end if;
  select * into v_crew from public.arena_crews where code_hash = v_hash;
  if not found then
    return;
  end if;
  select count(*) into v_count
  from public.arena_crew_members m
  where m.crew_id = v_crew.id
    and m.member_status = 'joined';
  crew_id := v_crew.id;
  name := v_crew.name;
  status := v_crew.status;
  capacity := 8;
  member_count := v_count;
  host_label := public.arena_display_label(v_crew.created_by);
  return next;
end;
$$;

comment on function public.arena_preview_crew(text) is
  'Hash-gated crew card. Name and count only. Never email, legal names, or video.';

create or replace function public.arena_create_crew(
  p_code_hash text,
  p_name text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_join_crew(p_code_hash text)
returns table (result text, crew_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_leave_crew(p_crew_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_disband_crew(p_crew_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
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
    and created_by = auth.uid()
    and status = 'active';
  return 'ok';
end;
$$;

create or replace function public.arena_rotate_crew_code(
  p_crew_id uuid,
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
$$;

create or replace function public.arena_ensure_active_season()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

create or replace function public.arena_season_competition_rows(p_season_id uuid)
returns table (
  athlete_id uuid,
  label text,
  crew_id uuid,
  crew_name text,
  match_id uuid,
  match_type public.arena_match_type,
  game_slug text,
  event_id uuid,
  score numeric,
  comparable_key text,
  measurement_class public.arena_measurement_class,
  completed_at timestamptz,
  leaderboard_eligible boolean,
  disqualified boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_season public.arena_seasons%rowtype;
begin
  if auth.uid() is null then
    return;
  end if;
  select * into v_season from public.arena_seasons where id = p_season_id;
  if not found then
    return;
  end if;

  return query
  select
    r.athlete_id,
    public.arena_display_label(r.athlete_id),
    mem.crew_id,
    c.name,
    r.match_id,
    m.match_type,
    m.game_slug,
    m.event_id,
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
$$;

comment on function public.arena_season_competition_rows(uuid) is
  'Season competition rows with display labels. No email, legal names, or video URLs.';

create or replace function public.arena_grant_achievement(
  p_achievement_type text,
  p_title text,
  p_season_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

revoke all on function public.is_arena_crew_host(uuid) from public, anon;
grant execute on function public.is_arena_crew_host(uuid) to authenticated;

revoke all on function public.is_arena_crew_member(uuid) from public, anon;
grant execute on function public.is_arena_crew_member(uuid) to authenticated;

revoke all on function public.arena_preview_crew(text) from public;
grant execute on function public.arena_preview_crew(text) to anon, authenticated;

revoke all on function public.arena_create_crew(text, text) from public, anon;
grant execute on function public.arena_create_crew(text, text) to authenticated;

revoke all on function public.arena_join_crew(text) from public, anon;
grant execute on function public.arena_join_crew(text) to authenticated;

revoke all on function public.arena_leave_crew(uuid) from public, anon;
grant execute on function public.arena_leave_crew(uuid) to authenticated;

revoke all on function public.arena_disband_crew(uuid) from public, anon;
grant execute on function public.arena_disband_crew(uuid) to authenticated;

revoke all on function public.arena_rotate_crew_code(uuid, text) from public, anon;
grant execute on function public.arena_rotate_crew_code(uuid, text) to authenticated;

revoke all on function public.arena_ensure_active_season() from public, anon;
grant execute on function public.arena_ensure_active_season() to authenticated;

revoke all on function public.arena_season_competition_rows(uuid) from public, anon;
grant execute on function public.arena_season_competition_rows(uuid) to authenticated;

revoke all on function public.arena_grant_achievement(text, text, uuid) from public, anon;
grant execute on function public.arena_grant_achievement(text, text, uuid) to authenticated;
