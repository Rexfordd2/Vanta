-- Server-side age lock for athletes.
-- Do not apply to production without explicit founder authorization.
--
-- Until now Vanta checked an athlete's age group only in the app. The age
-- group lives in athlete_profiles.settings (age_band, guardian_email,
-- guardian_attestation_at), and athlete_profiles_update_self lets a signed-in
-- athlete rewrite settings freely. A 15-year-old could therefore set
-- age_band = '18_plus' straight through the API and pass every adults-only
-- check the app makes. This migration moves the rules into the database:
--
--   1. Age group is set once by the athlete. After that, end-user sessions
--      cannot change or remove it. An athlete aged 13 to 17 with no guardian
--      consent on file may add the consent, but not change the age group.
--      Support (service_role) can still correct a wrong age group.
--   2. Profile and video sharing flags can be turned on only for adults and
--      for 13 to 17 year olds with guardian consent on file. Applies to every
--      writer, the server included.
--   3. Adults-only camera games (Collapse Runner, Move on Cue) only save
--      attempts for athletes whose age group is 18_plus. Applies to every
--      writer, the server included.
--   4. Athlete Houze sharing can be set to 'linked' only for adults and for
--      13 to 17 year olds with guardian consent on file. Applies to every
--      writer, the server included.
--
-- Missing or unknown age groups count as not adult and not eligible, the same
-- as src/lib/arena/adult-beta-access.ts and src/lib/athlete-houze-eligibility.ts.
-- Rows already stored are not rewritten; the rules apply to new writes only.

-- ─── Helpers ─────────────────────────────────────────────────────────────────

create or replace function public.settings_age_band(p_settings jsonb)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when jsonb_typeof(p_settings) = 'object'
     and p_settings ->> 'age_band' in ('under_13', '13_to_15', '16_to_17', '18_plus')
      then p_settings ->> 'age_band'
    else null
  end
$$;

comment on function public.settings_age_band(jsonb) is
  'The age_band in an athlete_profiles.settings value, or null when missing or not one of under_13, 13_to_15, 16_to_17, 18_plus.';

create or replace function public.settings_guardian_consent_on_file(p_settings jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select public.settings_age_band(p_settings) in ('13_to_15', '16_to_17')
     and coalesce(nullif(btrim(p_settings ->> 'guardian_attestation_at'), ''), null) is not null
$$;

comment on function public.settings_guardian_consent_on_file(jsonb) is
  'True when the settings hold a 13 to 17 age group with a guardian attestation on file.';

create or replace function public.settings_sharing_eligible(p_settings jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(
    public.settings_age_band(p_settings) = '18_plus'
      or public.settings_guardian_consent_on_file(p_settings),
    false
  )
$$;

comment on function public.settings_sharing_eligible(jsonb) is
  'Adults, and 13 to 17 year olds with guardian consent on file, may share. Under 13 and unknown age groups may not.';

-- Reads another athlete's settings, so it is not callable from the browser.
create or replace function public.athlete_age_band(p_athlete_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.settings_age_band(ap.settings)
  from public.athlete_profiles ap
  where ap.id = p_athlete_id
$$;

comment on function public.athlete_age_band(uuid) is
  'Stored age group for an athlete, or null. Server only: not executable by anon or authenticated.';

create or replace function public.athlete_sharing_eligible(p_athlete_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select public.settings_sharing_eligible(ap.settings)
     from public.athlete_profiles ap
     where ap.id = p_athlete_id),
    false
  )
$$;

comment on function public.athlete_sharing_eligible(uuid) is
  'Whether an athlete may share (adult, or 13 to 17 with guardian consent). Server only.';

create or replace function public.is_adults_only_challenge_slug(p_slug text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select split_part(coalesce(p_slug, ''), ':', 1) in ('collapse-runner', 'move-on-cue')
$$;

comment on function public.is_adults_only_challenge_slug(text) is
  'Challenge slugs of the adults-only beta games (audience adults_beta in src/lib/arena/game-pack.ts). Keep the two lists in step.';

revoke all on function public.settings_age_band(jsonb) from public, anon;
revoke all on function public.settings_guardian_consent_on_file(jsonb) from public, anon;
revoke all on function public.settings_sharing_eligible(jsonb) from public, anon;
revoke all on function public.is_adults_only_challenge_slug(text) from public, anon;
grant execute on function public.settings_age_band(jsonb) to authenticated, service_role;
grant execute on function public.settings_guardian_consent_on_file(jsonb) to authenticated, service_role;
grant execute on function public.settings_sharing_eligible(jsonb) to authenticated, service_role;
grant execute on function public.is_adults_only_challenge_slug(text) to authenticated, service_role;

revoke all on function public.athlete_age_band(uuid) from public, anon, authenticated;
revoke all on function public.athlete_sharing_eligible(uuid) from public, anon, authenticated;
grant execute on function public.athlete_age_band(uuid) to service_role;
grant execute on function public.athlete_sharing_eligible(uuid) to service_role;

-- ─── 1 and 2. athlete_profiles.settings ──────────────────────────────────────

create or replace function public.protect_athlete_age_group()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  -- Unqualified current_user. pg_catalog.current_user parses as a column.
  v_end_user boolean := current_user in ('anon', 'authenticated', 'authenticator');
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := coalesce(new.settings, '{}'::jsonb);
  v_old_band text;
  v_new_band text;
  v_age_changed boolean;
  v_key text;
begin
  -- An upsert's BEFORE INSERT sees only the proposed row. If it hits an
  -- existing row, BEFORE UPDATE then runs against the real stored settings.
  if tg_op = 'UPDATE' then
    v_old := coalesce(old.settings, '{}'::jsonb);
  end if;
  if jsonb_typeof(v_old) <> 'object' then v_old := '{}'::jsonb; end if;
  if jsonb_typeof(v_new) <> 'object' then v_new := '{}'::jsonb; end if;

  v_old_band := public.settings_age_band(v_old);
  v_new_band := public.settings_age_band(v_new);
  v_age_changed :=
       (v_new -> 'age_band') is distinct from (v_old -> 'age_band')
    or (v_new -> 'guardian_email') is distinct from (v_old -> 'guardian_email')
    or (v_new -> 'guardian_attestation_at') is distinct from (v_old -> 'guardian_attestation_at');

  -- Rule 1: end users set the age group once.
  if v_end_user and v_age_changed then
    if v_old_band = '18_plus' or v_old_band = 'under_13'
       or public.settings_guardian_consent_on_file(v_old) then
      raise exception 'age group is already on file; contact support to change it'
        using errcode = '42501';
    end if;

    if v_old_band is not null and v_new_band is distinct from v_old_band then
      raise exception 'age group is already on file; contact support to change it'
        using errcode = '42501';
    end if;

    if (v_new -> 'age_band') is not null
       and jsonb_typeof(v_new -> 'age_band') <> 'null'
       and v_new_band is null then
      raise exception 'age group must be under_13, 13_to_15, 16_to_17 or 18_plus'
        using errcode = '22023';
    end if;

    if nullif(btrim(v_new ->> 'guardian_attestation_at'), '') is not null then
      if v_new_band not in ('13_to_15', '16_to_17') or v_new_band is null then
        raise exception 'guardian consent applies only to athletes 13 to 17'
          using errcode = '22023';
      end if;
      if coalesce(v_new ->> 'guardian_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
        raise exception 'guardian consent needs a guardian email'
          using errcode = '22023';
      end if;
    end if;
  end if;

  -- Rule 2: sharing flags turn on only for eligible athletes, whoever writes.
  foreach v_key in array array['profile_sharing_enabled', 'video_sharing_enabled'] loop
    if (v_new ->> v_key) = 'true'
       and (v_old ->> v_key) is distinct from 'true'
       and not public.settings_sharing_eligible(v_new) then
      raise exception '% needs an adult age group or guardian consent on file', v_key
        using errcode = '42501';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists protect_athlete_age_group on public.athlete_profiles;
create trigger protect_athlete_age_group
before insert or update on public.athlete_profiles
for each row
execute function public.protect_athlete_age_group();

comment on function public.protect_athlete_age_group() is
  'End-user sessions set age_band once; 13 to 17 may later add guardian consent only. Sharing flags turn on only for adults or 13 to 17 with consent, for every writer. service_role can correct an age group.';

revoke all on function public.protect_athlete_age_group() from public, anon, authenticated;

-- ─── 3. Adults-only camera games ─────────────────────────────────────────────

create or replace function public.enforce_adults_only_challenge_attempts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_adults_only_challenge_slug(new.challenge_slug) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.athlete_id is not distinct from old.athlete_id
     and new.challenge_slug is not distinct from old.challenge_slug then
    return new;
  end if;
  if public.athlete_age_band(new.athlete_id) is distinct from '18_plus' then
    raise exception 'this game is open to athletes 18 and over'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_adults_only_challenge_attempts on public.challenge_attempts;
create trigger enforce_adults_only_challenge_attempts
before insert or update on public.challenge_attempts
for each row
execute function public.enforce_adults_only_challenge_attempts();

comment on function public.enforce_adults_only_challenge_attempts() is
  'Adults-only beta game attempts are saved only for athletes whose stored age group is 18_plus. Applies to every writer.';

revoke all on function public.enforce_adults_only_challenge_attempts() from public, anon, authenticated;

-- ─── 4. Athlete Houze sharing ────────────────────────────────────────────────

create or replace function public.enforce_athlete_houze_link_eligibility()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status <> 'linked' then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.status = 'linked'
     and new.athlete_id is not distinct from old.athlete_id then
    return new;
  end if;
  if not public.athlete_sharing_eligible(new.athlete_id) then
    raise exception 'Athlete Houze sharing needs an adult age group or guardian consent on file'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_athlete_houze_link_eligibility on public.athlete_houze_links;
create trigger enforce_athlete_houze_link_eligibility
before insert or update on public.athlete_houze_links
for each row
execute function public.enforce_athlete_houze_link_eligibility();

comment on function public.enforce_athlete_houze_link_eligibility() is
  'A link can be set to linked only for adults, or 13 to 17 with guardian consent on file. Applies to every writer. Disconnecting is always allowed.';

revoke all on function public.enforce_athlete_houze_link_eligibility() from public, anon, authenticated;
