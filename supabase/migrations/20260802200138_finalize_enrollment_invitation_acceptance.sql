-- Atomic invitation acceptance finalization.
-- Invariant: a failed acceptance must never leave an unrecoverable partial
-- application enrollment. Profile bootstrap, role-specific rows, roster/team
-- bootstrap, and invitation consumption occur in one database transaction.
-- Auth password updates remain outside this function (Auth API boundary) and
-- must complete before this RPC is invoked by the application.
--
-- Does not restore authenticated INSERT policies on public.team_athletes.

create or replace function public.finalize_enrollment_invitation_acceptance(
  p_full_name text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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

  select lower(btrim(u.email))
  into v_email
  from auth.users u
  where u.id = v_uid;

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
$$;

revoke all on function public.finalize_enrollment_invitation_acceptance(text) from public;
revoke all on function public.finalize_enrollment_invitation_acceptance(text) from anon;
grant execute on function public.finalize_enrollment_invitation_acceptance(text) to authenticated;
grant execute on function public.finalize_enrollment_invitation_acceptance(text) to service_role;

comment on function public.finalize_enrollment_invitation_acceptance(text) is
  'Atomic invite enrollment finalizer. Derives auth.uid()/email server-side, locks the pending invitation, upserts role rows and roster/team bootstrap, then consumes the invitation in one transaction. Returns completed|already_completed|expired|revoked|invalid|no_team. Does not grant direct team_athletes INSERT to coaches.';
