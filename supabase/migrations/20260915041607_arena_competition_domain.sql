-- Vanta Arena competition domain.
-- Additive. Does not alter challenge_attempts analysis truth.
-- Local/staging apply only after operator approval (same bar as challenge_attempts).

-- ─── Enums ───────────────────────────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_match_type' and n.nspname = 'public'
  ) then
    create type public.arena_match_type as enum (
      'solo',
      'async_duel',
      'live_duel',
      'group',
      'event'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_match_status' and n.nspname = 'public'
  ) then
    create type public.arena_match_status as enum (
      'draft',
      'open',
      'active',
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
    where t.typname = 'arena_match_visibility' and n.nspname = 'public'
  ) then
    create type public.arena_match_visibility as enum (
      'private',
      'participants',
      'event_display'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_player_join_status' and n.nspname = 'public'
  ) then
    create type public.arena_player_join_status as enum (
      'invited',
      'joined',
      'declined',
      'forfeited'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_measurement_class' and n.nspname = 'public'
  ) then
    create type public.arena_measurement_class as enum (
      'camera_verified',
      'camera_estimated',
      'connected_hardware',
      'manual',
      'unavailable'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'arena_invite_status' and n.nspname = 'public'
  ) then
    create type public.arena_invite_status as enum (
      'pending',
      'redeemed',
      'expired',
      'revoked'
    );
  end if;
end $$;

-- ─── Tables ──────────────────────────────────────────────────────────────────

create table if not exists public.arena_matches (
  id uuid primary key default gen_random_uuid(),
  game_slug text not null,
  match_type public.arena_match_type not null,
  status public.arena_match_status not null default 'draft',
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  starts_at timestamptz,
  completed_at timestamptz,
  visibility public.arena_match_visibility not null default 'private',
  -- Reserved for Prompt 8 / 5. No FK yet — those tables do not exist.
  event_id uuid,
  room_id uuid,
  rules_version text not null default 'arena-rules-v1',
  scoring_version text not null default 'arena-scoring-v1',
  constraint arena_matches_game_slug_len check (
    char_length(game_slug) between 1 and 80
  ),
  constraint arena_matches_version_len check (
    char_length(rules_version) between 1 and 64
    and char_length(scoring_version) between 1 and 64
  ),
  constraint arena_matches_complete_timestamp check (
    status <> 'complete' or completed_at is not null
  )
);

comment on table public.arena_matches is
  'Arena competition matches. Analysis/video truth stays on challenge_attempts and rep_* tables.';

create table if not exists public.arena_match_players (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.arena_matches (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  join_status public.arena_player_join_status not null default 'joined',
  seed_order integer,
  final_score numeric,
  final_rank integer,
  measurement_class public.arena_measurement_class,
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_match_players_unique unique (match_id, athlete_id),
  constraint arena_match_players_seed_positive check (
    seed_order is null or seed_order >= 1
  ),
  constraint arena_match_players_rank_positive check (
    final_rank is null or final_rank >= 1
  ),
  constraint arena_match_players_score_honesty check (
    final_score is null
    or (final_score >= 0 and measurement_class is distinct from 'unavailable')
  )
);

comment on table public.arena_match_players is
  'Match roster. final_score/final_rank are written only by trusted RPCs, not client UPDATE.';

create table if not exists public.arena_match_results (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.arena_matches (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  challenge_attempt_id uuid references public.challenge_attempts (id) on delete set null,
  rep_analysis_id uuid references public.rep_analyses (id) on delete set null,
  score numeric,
  measurement_class public.arena_measurement_class not null,
  scoring_version text not null,
  rules_version text not null,
  comparable_key text not null,
  completed_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_match_results_player unique (match_id, athlete_id),
  constraint arena_match_results_score_honesty check (
    (measurement_class = 'unavailable' and score is null)
    or (
      measurement_class <> 'unavailable'
      and (score is null or score >= 0)
    )
  ),
  constraint arena_match_results_version_len check (
    char_length(scoring_version) between 1 and 64
    and char_length(rules_version) between 1 and 64
    and char_length(comparable_key) between 1 and 240
  )
);

comment on table public.arena_match_results is
  'Competition result linkage. References challenge_attempts / rep_analyses. Never stores video URLs or pose JSON.';

comment on column public.arena_match_results.challenge_attempt_id is
  'Canonical attempt row. Do not copy analysis payloads or private storage paths.';

comment on column public.arena_match_results.rep_analysis_id is
  'Optional analysis pointer. Playback remains behind existing rep RLS.';

alter table public.arena_match_results
  add column if not exists leaderboard_eligible boolean
  generated always as (
    score is not null
    and measurement_class in (
      'camera_verified',
      'camera_estimated',
      'connected_hardware'
    )
  ) stored;

create table if not exists public.arena_invites (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.arena_matches (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete restrict,
  token_hash text not null,
  short_code_hash text,
  status public.arena_invite_status not null default 'pending',
  expires_at timestamptz not null,
  redeemed_at timestamptz,
  redeemed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint arena_invites_token_hash_len check (char_length(token_hash) = 64),
  constraint arena_invites_short_code_hash_len check (
    short_code_hash is null or char_length(short_code_hash) = 64
  )
);

comment on table public.arena_invites is
  'Hashed match invite tokens. Raw tokens/short codes never stored. Not a friend graph.';

-- ─── Indexes (FKs + RLS predicates) ──────────────────────────────────────────

create index if not exists arena_matches_created_by_idx
  on public.arena_matches (created_by, created_at desc);
create index if not exists arena_matches_status_game_idx
  on public.arena_matches (status, game_slug);
create index if not exists arena_matches_event_id_idx
  on public.arena_matches (event_id)
  where event_id is not null;
create index if not exists arena_matches_room_id_idx
  on public.arena_matches (room_id)
  where room_id is not null;

create index if not exists arena_match_players_athlete_idx
  on public.arena_match_players (athlete_id, created_at desc);
create index if not exists arena_match_players_match_idx
  on public.arena_match_players (match_id, seed_order);

create unique index if not exists arena_match_results_attempt_uidx
  on public.arena_match_results (challenge_attempt_id)
  where challenge_attempt_id is not null;
create index if not exists arena_match_results_match_idx
  on public.arena_match_results (match_id, leaderboard_eligible);
create index if not exists arena_match_results_analysis_idx
  on public.arena_match_results (rep_analysis_id)
  where rep_analysis_id is not null;
create index if not exists arena_match_results_athlete_idx
  on public.arena_match_results (athlete_id, completed_at desc);

create unique index if not exists arena_invites_token_hash_uidx
  on public.arena_invites (token_hash);
create unique index if not exists arena_invites_short_code_hash_uidx
  on public.arena_invites (short_code_hash)
  where short_code_hash is not null;
create index if not exists arena_invites_match_idx
  on public.arena_invites (match_id, status);
create index if not exists arena_invites_created_by_idx
  on public.arena_invites (created_by);

drop trigger if exists set_arena_matches_updated_at on public.arena_matches;
create trigger set_arena_matches_updated_at
before update on public.arena_matches
for each row execute function public.set_updated_at();

drop trigger if exists set_arena_match_players_updated_at on public.arena_match_players;
create trigger set_arena_match_players_updated_at
before update on public.arena_match_players
for each row execute function public.set_updated_at();

drop trigger if exists set_arena_match_results_updated_at on public.arena_match_results;
create trigger set_arena_match_results_updated_at
before update on public.arena_match_results
for each row execute function public.set_updated_at();

drop trigger if exists set_arena_invites_updated_at on public.arena_invites;
create trigger set_arena_invites_updated_at
before update on public.arena_invites
for each row execute function public.set_updated_at();

-- ─── Lifecycle + score immutability ──────────────────────────────────────────

create or replace function public.arena_match_status_is_allowed(
  p_from public.arena_match_status,
  p_to public.arena_match_status
)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    p_from = p_to
    or (p_from = 'draft' and p_to in ('open', 'active', 'cancelled'))
    or (p_from = 'open' and p_to in ('active', 'cancelled'))
    or (p_from = 'active' and p_to in ('complete', 'cancelled'))
$$;

create or replace function public.tg_arena_matches_lifecycle()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if not public.arena_match_status_is_allowed(old.status, new.status) then
      raise exception 'illegal arena match transition: % -> %', old.status, new.status
        using errcode = '22023';
    end if;
    if new.status = 'active' and new.starts_at is null then
      new.starts_at := timezone('utc', now());
    end if;
    if new.status = 'complete' and new.completed_at is null then
      new.completed_at := timezone('utc', now());
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists arena_matches_lifecycle on public.arena_matches;
create trigger arena_matches_lifecycle
before update on public.arena_matches
for each row execute function public.tg_arena_matches_lifecycle();

create or replace function public.tg_arena_protect_scores()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_table_name = 'arena_match_results' then
      raise exception 'arena results cannot be written by the client'
        using errcode = '42501';
    end if;
    if tg_table_name = 'arena_match_players' and tg_op = 'UPDATE' then
      if new.final_score is distinct from old.final_score
        or new.final_rank is distinct from old.final_rank
        or new.measurement_class is distinct from old.measurement_class
        or new.completed_at is distinct from old.completed_at
      then
        raise exception 'arena player scores cannot be written by the client'
          using errcode = '42501';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists arena_match_players_protect_scores on public.arena_match_players;
create trigger arena_match_players_protect_scores
before update on public.arena_match_players
for each row execute function public.tg_arena_protect_scores();

drop trigger if exists arena_match_results_protect_insert on public.arena_match_results;
create trigger arena_match_results_protect_insert
before insert or update or delete on public.arena_match_results
for each row execute function public.tg_arena_protect_scores();

create or replace function public.tg_arena_player_join_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' and current_user in ('authenticated', 'anon') then
    if new.athlete_id is distinct from auth.uid() then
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
$$;

drop trigger if exists arena_match_players_join_status on public.arena_match_players;
create trigger arena_match_players_join_status
before insert or update on public.arena_match_players
for each row execute function public.tg_arena_player_join_status();

-- ─── Authorization helpers (auth.uid(), never JWT user-meta claims) ──────────

create or replace function public.is_arena_match_host(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.arena_matches m
    where m.id = p_match_id
      and m.created_by = (select auth.uid())
  )
$$;

create or replace function public.is_arena_match_participant(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.arena_match_players p
    where p.match_id = p_match_id
      and p.athlete_id = (select auth.uid())
      and p.join_status in ('invited', 'joined', 'forfeited')
  )
$$;

create or replace function public.is_arena_match_assigned_coach(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.arena_match_players p
    where p.match_id = p_match_id
      and public.is_assigned_athlete(p.athlete_id)
  )
$$;

create or replace function public.arena_display_label(p_athlete_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text;
  v_age text;
  v_sharing boolean;
begin
  select
    nullif(btrim(ap.display_name), ''),
    ap.settings ->> 'age_band',
    coalesce((ap.settings ->> 'profile_sharing_enabled')::boolean, false)
  into v_name, v_age, v_sharing
  from public.athlete_profiles ap
  where ap.id = p_athlete_id;

  if not found then
    return 'Athlete';
  end if;
  -- Minors and anyone who has not opted in stay generic.
  if v_sharing is not true or v_age is distinct from '18_plus' then
    return 'Athlete';
  end if;
  return coalesce(v_name, 'Athlete');
end;
$$;

-- ─── RLS ─────────────────────────────────────────────────────────────────────

alter table public.arena_matches enable row level security;
alter table public.arena_match_players enable row level security;
alter table public.arena_match_results enable row level security;
alter table public.arena_invites enable row level security;

drop policy if exists arena_matches_select on public.arena_matches;
create policy arena_matches_select
on public.arena_matches
for select
to authenticated
using (
  created_by = (select auth.uid())
  or public.is_arena_match_participant(id)
  or public.is_arena_match_assigned_coach(id)
);

drop policy if exists arena_matches_insert on public.arena_matches;
create policy arena_matches_insert
on public.arena_matches
for insert
to authenticated
with check (
  created_by = (select auth.uid())
);

drop policy if exists arena_matches_update_host on public.arena_matches;
create policy arena_matches_update_host
on public.arena_matches
for update
to authenticated
using (created_by = (select auth.uid()))
with check (created_by = (select auth.uid()));

drop policy if exists arena_match_players_select on public.arena_match_players;
create policy arena_match_players_select
on public.arena_match_players
for select
to authenticated
using (
  athlete_id = (select auth.uid())
  or public.is_arena_match_host(match_id)
  or public.is_arena_match_participant(match_id)
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists arena_match_players_insert_self on public.arena_match_players;
create policy arena_match_players_insert_self
on public.arena_match_players
for insert
to authenticated
with check (
  athlete_id = (select auth.uid())
  and (
    public.is_arena_match_host(match_id)
    or exists (
      select 1
      from public.arena_matches m
      where m.id = match_id
        and m.status in ('open', 'active')
        and m.match_type in ('group', 'event')
    )
  )
);

drop policy if exists arena_match_players_update_self on public.arena_match_players;
create policy arena_match_players_update_self
on public.arena_match_players
for update
to authenticated
using (athlete_id = (select auth.uid()))
with check (athlete_id = (select auth.uid()));

drop policy if exists arena_match_results_select on public.arena_match_results;
create policy arena_match_results_select
on public.arena_match_results
for select
to authenticated
using (
  athlete_id = (select auth.uid())
  or public.is_arena_match_host(match_id)
  or public.is_arena_match_participant(match_id)
  or public.is_assigned_athlete(athlete_id)
);

-- No insert/update/delete policies on results for authenticated — RPC only.

drop policy if exists arena_invites_select on public.arena_invites;
create policy arena_invites_select
on public.arena_invites
for select
to authenticated
using (
  created_by = (select auth.uid())
  or redeemed_by = (select auth.uid())
  or public.is_arena_match_host(match_id)
);

drop policy if exists arena_invites_insert_host on public.arena_invites;
create policy arena_invites_insert_host
on public.arena_invites
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and public.is_arena_match_host(match_id)
);

-- ─── Grants: authenticated cannot write scores; anon sees nothing ────────────

revoke all on table public.arena_matches from anon, authenticated;
grant select, insert on table public.arena_matches to authenticated;
grant update (status, starts_at, completed_at, visibility) on table public.arena_matches to authenticated;

revoke all on table public.arena_match_players from anon, authenticated;
grant select, insert on table public.arena_match_players to authenticated;
grant update (join_status) on table public.arena_match_players to authenticated;

revoke all on table public.arena_match_results from anon, authenticated;
grant select on table public.arena_match_results to authenticated;

revoke all on table public.arena_invites from anon, authenticated;
grant select, insert on table public.arena_invites to authenticated;

-- ─── PII-safe projection (no names, ids of athletes, or video fields) ────────

create or replace view public.arena_leaderboard_projection
with (security_invoker = true) as
select
  r.id as result_id,
  r.match_id,
  m.game_slug,
  m.match_type,
  r.score,
  r.measurement_class,
  r.scoring_version,
  r.rules_version,
  r.comparable_key,
  r.leaderboard_eligible,
  r.completed_at,
  p.final_rank
from public.arena_match_results r
join public.arena_matches m on m.id = r.match_id
join public.arena_match_players p
  on p.match_id = r.match_id
 and p.athlete_id = r.athlete_id;

comment on view public.arena_leaderboard_projection is
  'Invoker-secured score projection. No athlete ids, legal names, or video URLs.';

revoke all on public.arena_leaderboard_projection from anon;
grant select on public.arena_leaderboard_projection to authenticated;

-- ─── Trusted RPCs ────────────────────────────────────────────────────────────

create or replace function public.arena_preview_invite(p_secret_hash text)
returns table (
  invite_id uuid,
  match_id uuid,
  game_slug text,
  match_type public.arena_match_type,
  match_status public.arena_match_status,
  rules_version text,
  scoring_version text,
  challenger_label text,
  score_to_beat numeric,
  measurement_class public.arena_measurement_class,
  expires_at timestamptz,
  invite_status public.arena_invite_status
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hash text := lower(btrim(coalesce(p_secret_hash, '')));
begin
  if char_length(v_hash) <> 64 then
    return;
  end if;

  return query
  select
    i.id,
    m.id,
    m.game_slug,
    m.match_type,
    m.status,
    m.rules_version,
    m.scoring_version,
    public.arena_display_label(m.created_by),
    (
      select r.score
      from public.arena_match_results r
      where r.match_id = m.id
        and r.athlete_id = m.created_by
      order by r.completed_at desc
      limit 1
    ),
    (
      select r.measurement_class
      from public.arena_match_results r
      where r.match_id = m.id
        and r.athlete_id = m.created_by
      order by r.completed_at desc
      limit 1
    ),
    i.expires_at,
    case
      when i.status = 'pending' and i.expires_at <= timezone('utc', now()) then 'expired'::public.arena_invite_status
      else i.status
    end
  from public.arena_invites i
  join public.arena_matches m on m.id = i.match_id
  where (i.token_hash = v_hash or i.short_code_hash = v_hash)
  limit 1;
end;
$$;

create or replace function public.arena_redeem_invite(p_secret_hash text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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

  insert into public.arena_match_players (match_id, athlete_id, join_status)
  values (v_match.id, v_uid, 'joined')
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

  return 'ok';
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
    return v_row;
  end if;

  -- Never invent a score. Missing/unscorable measurements stay null + unavailable.
  if v_class = 'unavailable' or v_score is null or v_score < 0 then
    v_score := null;
    if v_class is null then
      v_class := 'unavailable';
    end if;
    if v_score is null and v_class <> 'unavailable' and v_class <> 'manual' then
      -- estimated/verified/hardware with no number is unscorable, not a zero.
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

  return v_row;
end;
$$;

create or replace function public.arena_recompute_match_ranks(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_arena_match_host(p_match_id)
     and not public.is_arena_match_participant(p_match_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  with ranked as (
    select
      p.id,
      case
        when p.final_score is null then null
        else rank() over (
          order by p.final_score desc nulls last, p.completed_at asc nulls last
        )
      end as new_rank
    from public.arena_match_players p
    where p.match_id = p_match_id
      and p.join_status in ('joined', 'forfeited')
  )
  update public.arena_match_players p
  set final_rank = ranked.new_rank
  from ranked
  where p.id = ranked.id;
end;
$$;

revoke all on function public.arena_preview_invite(text) from public, anon;
grant execute on function public.arena_preview_invite(text) to authenticated;

revoke all on function public.arena_redeem_invite(text) from public, anon;
grant execute on function public.arena_redeem_invite(text) to authenticated;

revoke all on function public.arena_finalize_match_result(
  uuid, uuid, uuid, numeric, public.arena_measurement_class, text, text, text
) from public, anon;
grant execute on function public.arena_finalize_match_result(
  uuid, uuid, uuid, numeric, public.arena_measurement_class, text, text, text
) to authenticated;

revoke all on function public.arena_recompute_match_ranks(uuid) from public, anon;
grant execute on function public.arena_recompute_match_ranks(uuid) to authenticated;

revoke all on function public.is_arena_match_host(uuid) from public, anon;
grant execute on function public.is_arena_match_host(uuid) to authenticated;

revoke all on function public.is_arena_match_participant(uuid) from public, anon;
grant execute on function public.is_arena_match_participant(uuid) to authenticated;

revoke all on function public.is_arena_match_assigned_coach(uuid) from public, anon;
grant execute on function public.is_arena_match_assigned_coach(uuid) to authenticated;

revoke all on function public.arena_display_label(uuid) from public, anon;
grant execute on function public.arena_display_label(uuid) to authenticated;

revoke all on function public.arena_match_status_is_allowed(
  public.arena_match_status,
  public.arena_match_status
) from public, anon;
