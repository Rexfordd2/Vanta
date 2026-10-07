-- Prompt 4 — asynchronous friend challenges.
-- Additive. Does not alter challenge_attempts analysis truth.
-- Invite preview is hash-gated (anon allowed). Redeem stays authenticated.

alter table public.arena_matches
  add column if not exists rules_snapshot jsonb not null default '{}'::jsonb;

alter table public.arena_matches
  drop constraint if exists arena_matches_rules_snapshot_object;

alter table public.arena_matches
  add constraint arena_matches_rules_snapshot_object check (
    jsonb_typeof(rules_snapshot) = 'object'
    and not (rules_snapshot ? 'video_url')
    and not (rules_snapshot ? 'videoUrl')
    and not (rules_snapshot ? 'full_name')
    and not (rules_snapshot ? 'fullName')
    and not (rules_snapshot ? 'email')
    and not (rules_snapshot ? 'storage_path')
  );

comment on column public.arena_matches.rules_snapshot is
  'Comparable game rules for rematch. No video URLs, legal names, or analysis blobs.';

-- ─── Preview: drop to change RETURNS TABLE, then recreate ────────────────────

drop function if exists public.arena_preview_invite(text);

create function public.arena_preview_invite(p_secret_hash text)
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
  invite_status public.arena_invite_status,
  rules_snapshot jsonb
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
    end,
    m.rules_snapshot
  from public.arena_invites i
  join public.arena_matches m on m.id = i.match_id
  where (i.token_hash = v_hash or i.short_code_hash = v_hash)
  limit 1;
end;
$$;

comment on function public.arena_preview_invite(text) is
  'Hash-gated invite projection. Display label + score only. Never video URLs or legal names.';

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

  return v_row;
end;
$$;

revoke all on function public.arena_preview_invite(text) from public;
grant execute on function public.arena_preview_invite(text) to anon, authenticated;

revoke all on function public.arena_redeem_invite(text) from public, anon;
grant execute on function public.arena_redeem_invite(text) to authenticated;
