-- Repeat sign-in must persist the verified Clerk email on the existing profile.
-- The first provisioning function returned the existing profile id and left
-- the stored address unchanged. Identity remains the issuer plus subject.

create or replace function vanta_identity.provision_clerk_profile(
  p_issuer text,
  p_clerk_sub text,
  p_email text,
  p_full_name text
)
returns uuid
language plpgsql
security definer
set search_path = vanta_identity, public
as $$
declare
  v_profile uuid;
  v_email text := lower(trim(p_email));
begin
  if p_issuer is null
     or p_clerk_sub is null
     or p_clerk_sub ~* '@'
     or v_email is null
     or position('@' in v_email) < 2
     or v_email like '%@users.vanta.invalid'
     or not exists (
       select 1 from vanta_identity.allowed_issuers allowed
       where allowed.issuer = rtrim(p_issuer, '/')
     ) then
    raise exception 'clerk profile cannot be provisioned' using errcode = '42501';
  end if;

  select link.profile_id
  into v_profile
  from vanta_identity.clerk_links link
  where link.issuer = rtrim(p_issuer, '/')
    and link.clerk_sub = p_clerk_sub;

  if found then
    if exists (
      select 1
      from vanta_identity.clerk_links link
      where link.profile_id = v_profile
        and link.revoked_at is not null
    ) then
      raise exception 'clerk link is revoked' using errcode = '42501';
    end if;

    if exists (
      select 1
      from public.profiles profile
      where lower(profile.email) = v_email
        and profile.id <> v_profile
    ) then
      raise exception 'verified email belongs to another profile' using errcode = '23505';
    end if;

    update public.profiles
    set email = v_email
    where id = v_profile
      and email is distinct from v_email;

    return v_profile;
  end if;

  if to_regclass('public.profiles') is null then
    raise exception 'profiles table is not available' using errcode = '42P01';
  end if;

  if exists (
    select 1
    from public.profiles profile
    where lower(profile.email) = v_email
  ) then
    raise exception 'verified email belongs to another profile' using errcode = '23505';
  end if;

  v_profile := gen_random_uuid();
  insert into public.profiles (id, role, email, full_name)
  values (
    v_profile,
    'athlete',
    v_email,
    coalesce(nullif(trim(p_full_name), ''), 'Vanta athlete')
  );

  insert into vanta_identity.clerk_links (issuer, clerk_sub, profile_id)
  values (rtrim(p_issuer, '/'), p_clerk_sub, v_profile);

  insert into vanta_identity.role_grants (profile_id, role, granted_by)
  values (v_profile, 'athlete', 'verified-clerk-session')
  on conflict (profile_id, role) do nothing;

  return v_profile;
end;
$$;
