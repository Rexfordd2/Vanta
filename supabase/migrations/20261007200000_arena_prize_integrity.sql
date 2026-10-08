-- Arena prize integrity: the client may submit evidence, the server decides the
-- competitive result.
--
-- 1. challenge_attempts, rep_analyses and analysis child tables become
--    server-written. Athletes keep SELECT on their own rows only.
-- 2. challenge_attempts gains provenance (score_authority, score_status,
--    arena_match_id, source_attempt_id, scored_at). Finalized attempts are
--    immutable; retries are new attempts.
-- 3. rep_analyses gains score_provenance so Arena can tell server pose analysis
--    apart from client-supplied metrics.
-- 4. arena_finalize_match_result accepts only server-scored, finalized attempts
--    bound to the match, and enforces party turn order.
-- 5. Client writes to arena_matches / arena_match_players are limited to the
--    solo and async-duel flows. Room and event matches are server-managed.
-- 6. Join RPCs are rate limited per athlete. Code previews become service-role
--    only; the app rate limits them by hashed client address.
-- 7. Season competition rows return opaque per-season keys instead of athlete,
--    match and event ids. Achievement grants become service-role only.
-- 8. Party rooms can resolve a stalled turn as "No score" (athlete, host, or
--    timeout). Turns only move forward. No score is ever invented.

-- ─── 1. challenge_attempts provenance ───────────────────────────────────────

alter table public.challenge_attempts
  add column if not exists score_authority text not null default 'legacy',
  add column if not exists score_status text not null default 'legacy',
  add column if not exists arena_match_id uuid references public.arena_matches (id) on delete set null,
  add column if not exists source_attempt_id uuid references public.challenge_attempts (id) on delete set null,
  add column if not exists scored_at timestamptz;

alter table public.challenge_attempts
  alter column score_authority set default 'pending',
  alter column score_status set default 'pending';

alter table public.challenge_attempts
  drop constraint if exists challenge_attempts_score_authority_check;
alter table public.challenge_attempts
  add constraint challenge_attempts_score_authority_check
  check (score_authority in (
    'legacy',
    'pending',
    'server_analysis',
    'server_local_device',
    'server_copy',
    'practice'
  ));

alter table public.challenge_attempts
  drop constraint if exists challenge_attempts_score_status_check;
alter table public.challenge_attempts
  add constraint challenge_attempts_score_status_check
  check (score_status in ('legacy', 'pending', 'finalized', 'failed'));

create index if not exists challenge_attempts_arena_match_id_idx
  on public.challenge_attempts (arena_match_id);

create unique index if not exists challenge_attempts_server_capture_uidx
  on public.challenge_attempts (rep_capture_id)
  where score_authority = 'server_analysis' and score_status = 'finalized';

comment on column public.challenge_attempts.score_authority is
  'Who decided the score. Only server_* authorities can enter Arena results. practice = client-reported or unbound evidence.';
comment on column public.challenge_attempts.score_status is
  'pending -> finalized | failed. Finalized and failed attempts are immutable.';

-- ─── 2. rep_analyses provenance ─────────────────────────────────────────────

alter table public.rep_analyses
  add column if not exists score_provenance text not null default 'legacy';

alter table public.rep_analyses
  drop constraint if exists rep_analyses_score_provenance_check;
alter table public.rep_analyses
  add constraint rep_analyses_score_provenance_check
  check (score_provenance in (
    'legacy',
    'server_pose',
    'server_no_evidence',
    'client_metrics'
  ));

comment on column public.rep_analyses.score_provenance is
  'server_pose = scored on the server from pose evidence. client_metrics = client-supplied observations (never Arena eligible).';

-- ─── 3. Server-only writes for score tables ─────────────────────────────────

do $$
declare
  v_policy record;
begin
  for v_policy in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'challenge_attempts',
        'rep_analyses',
        'metric_scores',
        'detected_faults',
        'recommended_cues'
      )
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  loop
    execute format('drop policy if exists %I on public.%I', v_policy.policyname, v_policy.tablename);
  end loop;
end;
$$;

revoke insert, update, delete on table public.challenge_attempts from anon, authenticated;
revoke insert, delete on table public.rep_analyses from anon, authenticated;
revoke update on table public.rep_analyses from anon;
revoke insert, update, delete on table public.metric_scores from anon, authenticated;
revoke insert, update, delete on table public.detected_faults from anon, authenticated;
revoke insert, update, delete on table public.recommended_cues from anon, authenticated;

-- Coaches may publish a reviewed analysis. They cannot change its score.
create policy rep_analyses_update_coach_publish
on public.rep_analyses
for update
to authenticated
using (public.is_assigned_athlete(athlete_id))
with check (public.is_assigned_athlete(athlete_id));

create or replace function public.tg_rep_analyses_score_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_allowed text[] := array['status', 'published_to_athlete', 'updated_at'];
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op <> 'UPDATE' then
      raise exception 'analysis results are written by the server'
        using errcode = '42501';
    end if;
    if (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
      raise exception 'analysis scores are written by the server'
        using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists rep_analyses_score_guard on public.rep_analyses;
create trigger rep_analyses_score_guard
before insert or update or delete on public.rep_analyses
for each row execute function public.tg_rep_analyses_score_guard();

create or replace function public.tg_analysis_children_server_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    raise exception 'analysis details are written by the server'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists metric_scores_server_only on public.metric_scores;
create trigger metric_scores_server_only
before insert or update or delete on public.metric_scores
for each row execute function public.tg_analysis_children_server_only();

drop trigger if exists detected_faults_server_only on public.detected_faults;
create trigger detected_faults_server_only
before insert or update or delete on public.detected_faults
for each row execute function public.tg_analysis_children_server_only();

drop trigger if exists recommended_cues_server_only on public.recommended_cues;
create trigger recommended_cues_server_only
before insert or update or delete on public.recommended_cues
for each row execute function public.tg_analysis_children_server_only();

-- Athletes still create and update their own captures (upload metadata,
-- status), but the score mirror is server-written.
create or replace function public.tg_rep_captures_score_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.primary_score is not null or new.rep_band is not null then
        raise exception 'capture scores are written by the server'
          using errcode = '42501';
      end if;
    elsif new.primary_score is distinct from old.primary_score
       or new.rep_band is distinct from old.rep_band then
      raise exception 'capture scores are written by the server'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists rep_captures_score_guard on public.rep_captures;
create trigger rep_captures_score_guard
before insert or update on public.rep_captures
for each row execute function public.tg_rep_captures_score_guard();

-- ─── 4. challenge_attempts integrity trigger ────────────────────────────────

create or replace function public.tg_challenge_attempts_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_fk text[] := array['rep_capture_id', 'rep_analysis_id', 'arena_match_id', 'source_attempt_id'];
  v_capture_created timestamptz;
  v_capture_owner uuid;
  v_analysis_id uuid;
  v_src public.challenge_attempts%rowtype;
  v_rounds jsonb;
begin
  if current_user in ('authenticated', 'anon') then
    raise exception 'challenge attempts are written by the server'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.athlete_id is distinct from old.athlete_id
       or new.created_at is distinct from old.created_at then
      raise exception 'attempt owner and start time are immutable'
        using errcode = '42501';
    end if;

    if old.score_status in ('finalized', 'failed') then
      v_old := to_jsonb(old) - 'updated_at';
      v_new := to_jsonb(new) - 'updated_at';
      if v_old is distinct from v_new then
        -- Only foreign-key ON DELETE SET NULL cascades may touch a closed attempt.
        if (v_new - v_fk) is distinct from (v_old - v_fk)
           or (new.rep_capture_id is not null and new.rep_capture_id is distinct from old.rep_capture_id)
           or (new.rep_analysis_id is not null and new.rep_analysis_id is distinct from old.rep_analysis_id)
           or (new.arena_match_id is not null and new.arena_match_id is distinct from old.arena_match_id)
           or (new.source_attempt_id is not null and new.source_attempt_id is distinct from old.source_attempt_id)
        then
          raise exception 'finalized attempts are immutable; start a new attempt'
            using errcode = '42501';
        end if;
      end if;
      return new;
    end if;
  end if;

  if new.score_status = 'legacy' or new.score_authority = 'legacy' then
    if tg_op = 'INSERT' or old.score_status <> 'legacy' or old.score_authority <> 'legacy' then
      raise exception 'legacy provenance cannot be assigned' using errcode = '22023';
    end if;
  end if;

  if new.score_status = 'pending' and new.score_authority <> 'pending' then
    raise exception 'pending attempts carry pending authority' using errcode = '22023';
  end if;
  if new.score_status in ('finalized', 'failed') and new.score_authority = 'pending' then
    raise exception 'closed attempts need a scoring authority' using errcode = '22023';
  end if;

  if new.score_status = 'finalized' then
    new.scored_at := coalesce(new.scored_at, timezone('utc', now()));

    if new.score_authority = 'server_analysis' then
      if new.rep_capture_id is null then
        raise exception 'server analysis requires a bound capture' using errcode = '22023';
      end if;
      select rc.created_at, rc.athlete_id
      into v_capture_created, v_capture_owner
      from public.rep_captures rc
      where rc.id = new.rep_capture_id;
      if not found or v_capture_owner is distinct from new.athlete_id then
        raise exception 'capture does not belong to the attempt owner' using errcode = '42501';
      end if;
      if v_capture_created < new.created_at then
        raise exception 'capture predates the attempt' using errcode = '22023';
      end if;
      select ra.id into v_analysis_id
      from public.rep_analyses ra
      where ra.rep_capture_id = new.rep_capture_id
        and ra.athlete_id = new.athlete_id
        and ra.score_provenance = 'server_pose';
      if v_analysis_id is null then
        raise exception 'capture has no server pose analysis' using errcode = '22023';
      end if;
      new.rep_analysis_id := v_analysis_id;
    elsif new.score_authority = 'server_local_device' then
      if new.challenge_slug not like 'react%' then
        raise exception 'local device scoring is limited to React' using errcode = '22023';
      end if;
      v_rounds := new.raw_output #> '{arena,react,rounds}';
      if v_rounds is null or jsonb_typeof(v_rounds) <> 'array' or jsonb_array_length(v_rounds) < 5 then
        raise exception 'local device score requires recorded rounds' using errcode = '22023';
      end if;
      if new.rhythm_score is not null or new.tempo_accuracy is not null or new.velocity_avg_mps is not null then
        raise exception 'local device score carries only the timing score' using errcode = '22023';
      end if;
    elsif new.score_authority = 'server_copy' then
      if new.source_attempt_id is null then
        raise exception 'server copy requires a source attempt' using errcode = '22023';
      end if;
      select * into v_src from public.challenge_attempts s where s.id = new.source_attempt_id;
      if not found
         or v_src.athlete_id is distinct from new.athlete_id
         or v_src.score_status <> 'finalized'
         or v_src.score_authority not in ('server_analysis', 'server_local_device') then
        raise exception 'server copy source is not server scored' using errcode = '42501';
      end if;
      if new.movement_score is distinct from v_src.movement_score
         or new.rhythm_score is distinct from v_src.rhythm_score
         or new.tempo_accuracy is distinct from v_src.tempo_accuracy
         or new.velocity_avg_mps is distinct from v_src.velocity_avg_mps
         or new.source is distinct from v_src.source
         or new.challenge_slug is distinct from v_src.challenge_slug
         or new.exercise_type is distinct from v_src.exercise_type then
        raise exception 'server copy must match its source' using errcode = '42501';
      end if;
      new.rep_capture_id := v_src.rep_capture_id;
      new.rep_analysis_id := v_src.rep_analysis_id;
      new.raw_output := v_src.raw_output;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists challenge_attempts_integrity on public.challenge_attempts;
create trigger challenge_attempts_integrity
before insert or update on public.challenge_attempts
for each row execute function public.tg_challenge_attempts_integrity();

-- ─── 5. Arena results carry the scoring authority ───────────────────────────

alter table public.arena_match_results
  add column if not exists score_authority text;

create or replace function public.tg_arena_results_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.score is distinct from old.score
      or new.challenge_attempt_id is distinct from old.challenge_attempt_id
      or new.rep_analysis_id is distinct from old.rep_analysis_id
      or new.measurement_class is distinct from old.measurement_class
      or new.scoring_version is distinct from old.scoring_version
      or new.rules_version is distinct from old.rules_version
      or new.comparable_key is distinct from old.comparable_key
      or new.attempt_source is distinct from old.attempt_source
      or new.confidence is distinct from old.confidence
      or new.score_authority is distinct from old.score_authority
      or new.athlete_id is distinct from old.athlete_id
      or new.match_id is distinct from old.match_id
    then
      raise exception 'arena accepted results are immutable'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- ─── 6. Client write guards for matches and players ─────────────────────────

create or replace function public.tg_arena_match_client_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.match_type not in ('solo', 'async_duel')
       or new.room_id is not null
       or new.event_id is not null then
      raise exception 'room and event matches are created by the server'
        using errcode = '42501';
    end if;
    if new.status <> 'draft' or new.completed_at is not null then
      raise exception 'new matches start as draft' using errcode = '22023';
    end if;
    return new;
  end if;

  if old.room_id is not null
     or old.event_id is not null
     or old.match_type not in ('solo', 'async_duel') then
    raise exception 'room and event matches are managed by the server'
      using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if new.status = 'complete' then
      raise exception 'arena results decide when a match completes'
        using errcode = '42501';
    end if;
    if not (
      (old.status = 'draft' and new.status in ('open', 'active', 'cancelled'))
      or (old.status in ('open', 'active') and new.status = 'cancelled')
    ) then
      raise exception 'illegal client match transition: % -> %', old.status, new.status
        using errcode = '22023';
    end if;
  end if;
  if new.completed_at is distinct from old.completed_at then
    raise exception 'arena results decide when a match completes'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists arena_matches_client_guard on public.arena_matches;
create trigger arena_matches_client_guard
before insert or update on public.arena_matches
for each row execute function public.tg_arena_match_client_guard();

create or replace function public.tg_arena_player_client_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_match public.arena_matches%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  select * into v_match from public.arena_matches m where m.id = new.match_id;
  if not found
     or v_match.created_by is distinct from auth.uid()
     or v_match.match_type not in ('solo', 'async_duel')
     or v_match.room_id is not null
     or v_match.event_id is not null
     or v_match.status <> 'draft' then
    raise exception 'arena players are seated by the server'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists arena_match_players_client_guard on public.arena_match_players;
create trigger arena_match_players_client_guard
before insert on public.arena_match_players
for each row execute function public.tg_arena_player_client_guard();

drop policy if exists arena_match_players_insert_self on public.arena_match_players;
create policy arena_match_players_insert_self
on public.arena_match_players
for insert
to authenticated
with check (
  athlete_id = (select auth.uid())
  and public.is_arena_match_host(match_id)
);

-- ─── 7. Party room turn recovery ────────────────────────────────────────────

alter table public.arena_rooms
  add column if not exists turn_started_at timestamptz;

alter table public.arena_room_members
  add column if not exists turn_outcome text,
  add column if not exists turn_outcome_reason text,
  add column if not exists turn_outcome_at timestamptz;

alter table public.arena_room_members
  drop constraint if exists arena_room_members_turn_outcome_check;
alter table public.arena_room_members
  add constraint arena_room_members_turn_outcome_check
  check (
    (turn_outcome is null and turn_outcome_reason is null)
    or (
      turn_outcome = 'no_score'
      and turn_outcome_reason in ('no_score_taken', 'host_skipped', 'turn_timeout')
    )
  );

update public.arena_rooms
set turn_started_at = coalesce(updated_at, started_at)
where status = 'live'
  and current_turn_athlete_id is not null
  and turn_started_at is null;

create or replace function public.tg_arena_rooms_turn_clock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.current_turn_athlete_id is distinct from old.current_turn_athlete_id then
    new.turn_started_at := case
      when new.current_turn_athlete_id is null then null
      else timezone('utc', now())
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists arena_rooms_turn_clock on public.arena_rooms;
create trigger arena_rooms_turn_clock
before update on public.arena_rooms
for each row execute function public.tg_arena_rooms_turn_clock();

create or replace function public.tg_arena_room_member_outcome_final()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.turn_outcome is not null
     and (
       new.turn_outcome is distinct from old.turn_outcome
       or new.turn_outcome_reason is distinct from old.turn_outcome_reason
       or new.turn_outcome_at is distinct from old.turn_outcome_at
     ) then
    raise exception 'a closed turn cannot be reopened' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists arena_room_members_outcome_final on public.arena_room_members;
create trigger arena_room_members_outcome_final
before update on public.arena_room_members
for each row execute function public.tg_arena_room_member_outcome_final();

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
    and m.turn_outcome is null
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

    update public.arena_matches
    set status = 'complete',
        completed_at = coalesce(completed_at, timezone('utc', now()))
    where id = v_room.match_id
      and status in ('open', 'active');
  elsif v_next is distinct from v_room.current_turn_athlete_id then
    update public.arena_rooms
    set current_turn_athlete_id = v_next
    where id = p_room_id
      and status = 'live';
  end if;
end;
$$;

create or replace function public.arena_room_resolve_turn(
  p_room_id uuid,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

comment on function public.arena_room_resolve_turn(uuid, text) is
  'Closes the current party turn as No score (athlete choice, host skip, or 5-minute timeout). Never writes a score. Turns only move forward.';

revoke all on function public.arena_room_resolve_turn(uuid, text) from public, anon;
grant execute on function public.arena_room_resolve_turn(uuid, text) to authenticated;

-- ─── 8. Finalize: server-scored, match-bound, turn-ordered ──────────────────

create or replace function public.arena_finalize_match_result(
  p_match_id uuid,
  p_challenge_attempt_id uuid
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
$$;

comment on function public.arena_finalize_match_result(uuid, uuid) is
  'SECURITY DEFINER. Accepts only finalized, server-scored attempts bound to this match. Enforces party turn order. No client score parameter.';

revoke all on function public.arena_finalize_match_result(uuid, uuid) from public, anon;
grant execute on function public.arena_finalize_match_result(uuid, uuid) to authenticated;

-- ─── 9. Rate-limited code lookups ───────────────────────────────────────────

create table if not exists public.arena_code_attempts (
  bucket text not null,
  actor_key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, actor_key)
);

alter table public.arena_code_attempts enable row level security;
revoke all on table public.arena_code_attempts from anon, authenticated;

comment on table public.arena_code_attempts is
  'Fixed-window join attempt counters keyed by a SHA-256 of the athlete id. No raw ids, codes, or addresses.';

create or replace function public.arena_consume_code_attempt(
  p_bucket text,
  p_limit integer default 20,
  p_window interval default interval '10 minutes'
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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
$$;

revoke all on function public.arena_consume_code_attempt(text, integer, interval) from public, anon, authenticated;

do $$
begin
  if to_regprocedure('public.arena_join_room_core(text)') is null then
    alter function public.arena_join_room(text) rename to arena_join_room_core;
  end if;
  if to_regprocedure('public.arena_join_event_core(text)') is null then
    alter function public.arena_join_event(text) rename to arena_join_event_core;
  end if;
  if to_regprocedure('public.arena_join_crew_core(text)') is null then
    alter function public.arena_join_crew(text) rename to arena_join_crew_core;
  end if;
  if to_regprocedure('public.arena_redeem_invite_core(text)') is null then
    alter function public.arena_redeem_invite(text) rename to arena_redeem_invite_core;
  end if;
end;
$$;

revoke all on function public.arena_join_room_core(text) from public, anon, authenticated;
revoke all on function public.arena_join_event_core(text) from public, anon, authenticated;
revoke all on function public.arena_join_crew_core(text) from public, anon, authenticated;
revoke all on function public.arena_redeem_invite_core(text) from public, anon, authenticated;

create or replace function public.arena_join_room(p_code_hash text)
returns table (result text, room_id uuid)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.arena_consume_code_attempt('room_join') then
    return query select 'rate_limited'::text, null::uuid;
    return;
  end if;
  return query select c.result, c.room_id from public.arena_join_room_core(p_code_hash) c;
end;
$$;

create or replace function public.arena_join_event(p_code_hash text)
returns table (result text, event_id uuid)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.arena_consume_code_attempt('event_join') then
    return query select 'rate_limited'::text, null::uuid;
    return;
  end if;
  return query select c.result, c.event_id from public.arena_join_event_core(p_code_hash) c;
end;
$$;

create or replace function public.arena_join_crew(p_code_hash text)
returns table (result text, crew_id uuid)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.arena_consume_code_attempt('crew_join') then
    return query select 'rate_limited'::text, null::uuid;
    return;
  end if;
  return query select c.result, c.crew_id from public.arena_join_crew_core(p_code_hash) c;
end;
$$;

create or replace function public.arena_redeem_invite(p_secret_hash text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.arena_consume_code_attempt('challenge_redeem') then
    return 'rate_limited';
  end if;
  return public.arena_redeem_invite_core(p_secret_hash);
end;
$$;

revoke all on function public.arena_join_room(text) from public, anon;
grant execute on function public.arena_join_room(text) to authenticated;
revoke all on function public.arena_join_event(text) from public, anon;
grant execute on function public.arena_join_event(text) to authenticated;
revoke all on function public.arena_join_crew(text) from public, anon;
grant execute on function public.arena_join_crew(text) to authenticated;
revoke all on function public.arena_redeem_invite(text) from public, anon;
grant execute on function public.arena_redeem_invite(text) to authenticated;

-- Previews are served by the app (service role) behind a durable limiter.
revoke all on function public.arena_preview_room(text) from public, anon, authenticated;
revoke all on function public.arena_preview_event(text) from public, anon, authenticated;
revoke all on function public.arena_preview_crew(text) from public, anon, authenticated;
revoke all on function public.arena_preview_invite(text) from public, anon, authenticated;
grant execute on function public.arena_preview_room(text) to service_role;
grant execute on function public.arena_preview_event(text) to service_role;
grant execute on function public.arena_preview_crew(text) to service_role;
grant execute on function public.arena_preview_invite(text) to service_role;

-- ─── 10. Season rows without raw ids; server-only achievement grants ────────

drop function if exists public.arena_season_competition_rows(uuid);

create function public.arena_season_competition_rows(p_season_id uuid)
returns table (
  competitor_key text,
  is_you boolean,
  label text,
  crew_id uuid,
  crew_name text,
  match_key text,
  match_type public.arena_match_type,
  game_slug text,
  event_key text,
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
  v_uid uuid := auth.uid();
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
$$;

comment on function public.arena_season_competition_rows(uuid) is
  'Season competition rows keyed by opaque per-season hashes. No athlete, match, or event ids; no email, legal names, or video URLs.';

revoke all on function public.arena_season_competition_rows(uuid) from public, anon;
grant execute on function public.arena_season_competition_rows(uuid) to authenticated;

create or replace function public.arena_grant_achievement_for(
  p_athlete_id uuid,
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
  v_id uuid;
begin
  if p_athlete_id is null then
    raise exception 'athlete required' using errcode = '22023';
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
  insert into public.arena_achievements (athlete_id, season_id, achievement_type, title)
  values (p_athlete_id, p_season_id, p_achievement_type, btrim(p_title))
  on conflict do nothing;
  select id into v_id
  from public.arena_achievements
  where athlete_id = p_athlete_id
    and achievement_type = p_achievement_type
    and season_id is not distinct from p_season_id
  limit 1;
  return v_id;
end;
$$;

revoke all on function public.arena_grant_achievement_for(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.arena_grant_achievement_for(uuid, text, text, uuid) to service_role;

revoke all on function public.arena_grant_achievement(text, text, uuid) from public, anon, authenticated;
