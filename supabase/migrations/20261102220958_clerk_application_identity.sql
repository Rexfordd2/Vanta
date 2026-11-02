-- Clerk is Vanta's application identity. Supabase Auth passwords are not migrated.
-- This file does not delete profiles, billing rows, or storage objects.
-- Apply it only after a counted inventory and a verified restore of the
-- inactive Vanta project. Do not apply it with `supabase db push --linked`
-- while that command targets production.

create schema if not exists vanta_identity;

revoke all on schema vanta_identity from public, anon, authenticated;
grant usage on schema vanta_identity to authenticated, service_role;

create table if not exists vanta_identity.allowed_issuers (
  issuer text primary key,
  environment text not null check (environment in ('development', 'production'))
);

insert into vanta_identity.allowed_issuers (issuer, environment)
values ('https://outgoing-mite-62.clerk.accounts.dev', 'development')
on conflict (issuer) do nothing;

create table if not exists vanta_identity.clerk_links (
  issuer text not null,
  clerk_sub text not null,
  profile_id uuid not null unique,
  linked_at timestamptz not null default timezone('utc', now()),
  revoked_at timestamptz,
  primary key (issuer, clerk_sub),
  check (clerk_sub !~* '@'),
  check (position('@' in issuer) = 0)
);

create table if not exists vanta_identity.role_grants (
  profile_id uuid not null,
  role text not null check (role in ('athlete', 'coach', 'administrator')),
  granted_by text not null,
  granted_at timestamptz not null default timezone('utc', now()),
  revoked_at timestamptz,
  primary key (profile_id, role)
);

alter table vanta_identity.allowed_issuers enable row level security;
alter table vanta_identity.clerk_links enable row level security;
alter table vanta_identity.role_grants enable row level security;
alter table vanta_identity.allowed_issuers force row level security;
alter table vanta_identity.clerk_links force row level security;
alter table vanta_identity.role_grants force row level security;

revoke all on table
  vanta_identity.allowed_issuers,
  vanta_identity.clerk_links,
  vanta_identity.role_grants
from public, anon, authenticated;

create or replace function vanta_identity.profile_id()
returns uuid
language sql
stable
security definer
set search_path = vanta_identity, public
as $$
  select link.profile_id
  from vanta_identity.clerk_links link
  join vanta_identity.allowed_issuers allowed
    on rtrim(allowed.issuer, '/') = rtrim(auth.jwt() ->> 'iss', '/')
  where link.issuer = allowed.issuer
    and link.clerk_sub = nullif(auth.jwt() ->> 'sub', '')
    and link.revoked_at is null
$$;

create or replace function vanta_identity.app_role()
returns text
language sql
stable
security definer
set search_path = vanta_identity, public
as $$
  select case grant_row.role
    when 'administrator' then 'admin'
    else grant_row.role
  end
  from vanta_identity.role_grants grant_row
  where grant_row.profile_id = vanta_identity.profile_id()
    and grant_row.revoked_at is null
    and grant_row.role in ('athlete', 'coach', 'administrator')
  order by case grant_row.role
    when 'administrator' then 0
    when 'coach' then 1
    when 'athlete' then 2
    else 3
  end
  limit 1
$$;

revoke all on function vanta_identity.profile_id() from public, anon;
revoke all on function vanta_identity.app_role() from public, anon;
grant execute on function vanta_identity.profile_id() to authenticated, service_role;
grant execute on function vanta_identity.app_role() to authenticated, service_role;

create or replace function public.current_vanta_session()
returns table (profile_id uuid, app_role text)
language sql
stable
security invoker
set search_path = vanta_identity, public
as $$
  select vanta_identity.profile_id(), vanta_identity.app_role()
$$;

revoke all on function public.current_vanta_session() from public, anon;
grant execute on function public.current_vanta_session() to authenticated;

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
     or not exists (
       select 1 from vanta_identity.allowed_issuers allowed
       where allowed.issuer = rtrim(p_issuer, '/')
     ) then
    raise exception 'clerk issuer is not allowed' using errcode = '42501';
  end if;

  select link.profile_id
  into v_profile
  from vanta_identity.clerk_links link
  where link.issuer = rtrim(p_issuer, '/')
    and link.clerk_sub = p_clerk_sub;

  if found then
    return case when exists (
      select 1 from vanta_identity.clerk_links link
      where link.profile_id = v_profile and link.revoked_at is null
    ) then v_profile else null end;
  end if;

  if to_regclass('public.profiles') is null then
    raise exception 'profiles table is not available' using errcode = '42P01';
  end if;

  v_profile := gen_random_uuid();
  insert into public.profiles (id, role, email, full_name)
  values (v_profile, 'athlete', v_email, coalesce(nullif(trim(p_full_name), ''), 'Vanta athlete'));

  insert into vanta_identity.clerk_links (issuer, clerk_sub, profile_id)
  values (rtrim(p_issuer, '/'), p_clerk_sub, v_profile);

  insert into vanta_identity.role_grants (profile_id, role, granted_by)
  values (v_profile, 'athlete', 'verified-clerk-session')
  on conflict (profile_id, role) do nothing;

  return v_profile;
end;
$$;

revoke all on function vanta_identity.provision_clerk_profile(text, text, text, text)
  from public, anon, authenticated;
grant execute on function vanta_identity.provision_clerk_profile(text, text, text, text)
  to service_role;

create or replace function public.provision_clerk_profile(
  p_issuer text,
  p_clerk_sub text,
  p_email text,
  p_full_name text
)
returns uuid
language sql
security invoker
set search_path = vanta_identity, public
as $$
  select vanta_identity.provision_clerk_profile(p_issuer, p_clerk_sub, p_email, p_full_name)
$$;

revoke all on function public.provision_clerk_profile(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.provision_clerk_profile(text, text, text, text)
  to service_role;

do $$
declare
  constraint_name text;
begin
  if to_regclass('public.profiles') is null then
    return;
  end if;

  select con.conname
  into constraint_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  join pg_class ref on ref.oid = con.confrelid
  join pg_namespace refn on refn.oid = ref.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'profiles'
    and con.contype = 'f'
    and refn.nspname = 'auth'
    and ref.relname = 'users';

  if constraint_name is not null then
    execute format('alter table public.profiles drop constraint %I', constraint_name);
  end if;
end $$;

do $$
begin
  if to_regtype('public.user_role') is null then
    return;
  end if;

  execute $fn$
    create or replace function public.current_user_role()
    returns public.user_role
    language sql
    stable
    security definer
    set search_path = vanta_identity, public
    as $body$
      select case vanta_identity.app_role()
        when 'athlete' then 'athlete'::public.user_role
        when 'coach' then 'coach'::public.user_role
        when 'admin' then 'admin'::public.user_role
        else null
      end
    $body$
  $fn$;

  comment on function public.current_user_role() is
    'Application role from vanta_identity.role_grants for the verified Clerk subject. JWT role=authenticated, user_metadata, and Clerk public metadata grant nothing.';
end $$;

-- Replace auth.uid() after Clerk cutover. A legacy Supabase Auth JWT has a
-- UUID subject and a Supabase issuer, so vanta_identity.profile_id() is null
-- and the rewritten policy denies the row.
do $$
declare
  pol record;
  command_name text;
  permissive_name text;
  role_list text;
  using_expr text;
  check_expr text;
  create_sql text;
begin
  for pol in
    select n.nspname as schemaname,
           c.relname as tablename,
           p.polname,
           p.polcmd,
           p.polpermissive,
           p.polroles,
           pg_get_expr(p.polqual, p.polrelid) as qual,
           pg_get_expr(p.polwithcheck, p.polrelid) as with_check
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'storage')
  loop
    using_expr := replace(pol.qual, 'auth.uid()', 'vanta_identity.profile_id()');
    check_expr := replace(pol.with_check, 'auth.uid()', 'vanta_identity.profile_id()');
    if using_expr is not distinct from pol.qual
       and check_expr is not distinct from pol.with_check then
      continue;
    end if;

    command_name := case pol.polcmd
      when 'r' then 'select'
      when 'a' then 'insert'
      when 'w' then 'update'
      when 'd' then 'delete'
      else 'all'
    end;
    permissive_name := case when pol.polpermissive then 'permissive' else 'restrictive' end;

    select coalesce(string_agg(quote_ident(role_name.rolname), ', '), 'public')
    into role_list
    from pg_roles role_name
    where role_name.oid = any(pol.polroles);

    if pol.polroles = array[0]::oid[] or role_list is null then
      role_list := 'public';
    end if;

    execute format('drop policy %I on %I.%I', pol.polname, pol.schemaname, pol.tablename);
    create_sql := format(
      'create policy %I on %I.%I as %s for %s to %s',
      pol.polname,
      pol.schemaname,
      pol.tablename,
      permissive_name,
      command_name,
      role_list
    );
    if using_expr is not null then
      create_sql := create_sql || ' using (' || using_expr || ')';
    end if;
    if check_expr is not null then
      create_sql := create_sql || ' with check (' || check_expr || ')';
    end if;
    execute create_sql;
  end loop;
end $$;

do $$
declare
  fn record;
begin
  for fn in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and pg_get_functiondef(p.oid) like '%auth.uid()%'
  loop
    execute replace(pg_get_functiondef(fn.oid), 'auth.uid()', 'vanta_identity.profile_id()');
  end loop;
end $$;
