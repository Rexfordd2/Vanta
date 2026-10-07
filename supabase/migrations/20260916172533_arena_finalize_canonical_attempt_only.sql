-- Score-trust close: Arena finalize accepts only a canonical attempt id.
-- The 8-argument client-score signature is dropped. Direct score writes stay
-- revoked. Accepted result snapshots are immutable after insert.
--
-- SECURITY DEFINER is required because authenticated has SELECT-only on
-- arena_match_results. The function checks auth.uid(), participant status,
-- attempt ownership, and derives the score from challenge_attempts.

-- Drop every legacy finalize signature that accepted a client score.
drop function if exists public.arena_finalize_match_result(
  uuid, uuid, uuid, numeric, public.arena_measurement_class, text, text, text
);
drop function if exists public.arena_finalize_match_result(
  uuid, uuid, uuid, numeric, text, text, text, text
);

revoke all on table public.arena_match_results from anon, authenticated, public;
grant select on table public.arena_match_results to authenticated;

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
    then
      raise exception 'arena accepted results are immutable'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists arena_match_results_immutable on public.arena_match_results;
create trigger arena_match_results_immutable
before update on public.arena_match_results
for each row execute function public.tg_arena_results_immutable();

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

  v_slug := v_match.game_slug;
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

  if v_score is not null and v_score < 0 then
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
    confidence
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
    v_attempt.confidence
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
  'SECURITY DEFINER: authenticated cannot INSERT arena_match_results. Derives score from owned challenge_attempts. No client score parameter.';

revoke all on function public.arena_finalize_match_result(uuid, uuid) from public, anon;
grant execute on function public.arena_finalize_match_result(uuid, uuid) to authenticated;
