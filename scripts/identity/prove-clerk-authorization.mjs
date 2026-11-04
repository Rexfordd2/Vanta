/**
 * Local authorization proof for the Clerk identity migration.
 * Uses a disposable local database. This is not hosted provider acceptance.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const psql = process.env.PSQL_BIN || "psql";
const database = "vanta_clerk_auth_proof";
const adminUrl = process.env.LOCAL_PG_ADMIN_URL || "postgresql://postgres@127.0.0.1:5433/postgres";
const proofUrl = adminUrl.replace(/\/postgres(\?|$)/, `/${database}$1`);
const migration = path
  .join(process.cwd(), "supabase/migrations/20261102220958_clerk_application_identity.sql")
  .replaceAll("\\", "/");

if (adminUrl.includes("supabase.co")) {
  console.error("refusing hosted database");
  process.exit(2);
}

const sql = `
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select case
    when coalesce(auth.jwt() ->> 'sub', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      then (auth.jwt() ->> 'sub')::uuid
    else null
  end
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
  if not exists (select 1 from pg_type where typname = 'user_role') then
    create type public.user_role as enum ('athlete', 'coach', 'admin');
  end if;
end $$;
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null,
  email text not null,
  full_name text not null
);
create table if not exists public.reps (
  id int primary key,
  athlete_id uuid not null,
  team_name text not null
);
alter table public.reps enable row level security;
drop policy if exists reps_self on public.reps;
create policy reps_self on public.reps for select to authenticated using (athlete_id = auth.uid());
grant select on public.reps to authenticated;
\\i '${migration}'
insert into public.profiles (id, role, email, full_name) values
  ('11111111-1111-4111-8111-111111111111', 'athlete', 'a@example.invalid', 'Athlete A'),
  ('22222222-2222-4222-8222-222222222222', 'athlete', 'b@example.invalid', 'Athlete B'),
  ('33333333-3333-4333-8333-333333333333', 'coach', 'coach@example.invalid', 'Coach A'),
  ('55555555-5555-4555-8555-555555555555', 'admin', 'admin@example.invalid', 'Administrator'),
  ('99999999-9999-4999-8999-999999999999', 'athlete', 'revoked@example.invalid', 'Revoked');
insert into public.reps (id, athlete_id, team_name) values
  (1, '11111111-1111-4111-8111-111111111111', 'north'),
  (2, '22222222-2222-4222-8222-222222222222', 'south');
insert into vanta_identity.clerk_links (issuer, clerk_sub, profile_id) values
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_athlete_a', '11111111-1111-4111-8111-111111111111'),
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_athlete_b', '22222222-2222-4222-8222-222222222222'),
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_coach_a', '33333333-3333-4333-8333-333333333333'),
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_admin', '55555555-5555-4555-8555-555555555555'),
  ('https://outgoing-mite-62.clerk.accounts.dev', 'user_revoked', '99999999-9999-4999-8999-999999999999');
insert into vanta_identity.role_grants (profile_id, role, granted_by) values
  ('11111111-1111-4111-8111-111111111111', 'athlete', 'proof'),
  ('22222222-2222-4222-8222-222222222222', 'athlete', 'proof'),
  ('33333333-3333-4333-8333-333333333333', 'coach', 'proof'),
  ('55555555-5555-4555-8555-555555555555', 'administrator', 'proof'),
  ('99999999-9999-4999-8999-999999999999', 'athlete', 'proof');
update vanta_identity.clerk_links set revoked_at = timezone('utc', now()) where clerk_sub = 'user_revoked';

select set_config('request.jwt.claims', '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_athlete_a","role":"authenticated"}', false);
set role authenticated;
select
  (select count(*) from public.reps) = 1 as athlete_a_sees_only_self,
  (select count(*) from public.reps where team_name = 'south') = 0 as cross_team_denied,
  vanta_identity.app_role() = 'athlete' as role_from_grant,
  auth.jwt() ->> 'role' = 'authenticated' as postgres_role_authenticated,
  vanta_identity.app_role() is distinct from auth.jwt() ->> 'role' as authenticated_is_not_privilege;
reset role;

select set_config('request.jwt.claims', '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_unlinked","role":"authenticated"}', false);
set role authenticated;
select vanta_identity.profile_id() is null as unlinked_denied, (select count(*) from public.reps) = 0 as unlinked_reads_nothing;
reset role;

select set_config('request.jwt.claims', '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_revoked","role":"authenticated"}', false);
set role authenticated;
select vanta_identity.profile_id() is null as revoked_denied;
reset role;

select set_config('request.jwt.claims', '{"iss":"https://puwjpnmlfwaxtrjtxxsj.supabase.co/auth/v1","sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', false);
set role authenticated;
select vanta_identity.profile_id() is null and (select count(*) from public.reps) = 0 as legacy_supabase_jwt_denied;
reset role;

select set_config('request.jwt.claims', '{"iss":"https://outgoing-mite-62.clerk.accounts.dev","sub":"user_admin","role":"authenticated"}', false);
set role authenticated;
select vanta_identity.app_role() = 'admin' as administrator_grant,
       auth.jwt() ->> 'role' = 'authenticated' as administrator_postgres_role,
       (select count(*) from public.reps) = 0 as administrator_does_not_bypass_ownership;
reset role;

do $$
begin
  execute 'set local role authenticated';
  begin
    insert into vanta_identity.role_grants (profile_id, role, granted_by)
    values ('11111111-1111-4111-8111-111111111111', 'administrator', 'client');
    raise exception 'self-elevation was accepted';
  exception
    when insufficient_privilege then
      null;
  end;
end $$;

select count(*) = 0 as policies_ignore_auth_uid
from pg_policies
where schemaname in ('public', 'storage')
  and (coalesce(qual, '') like '%auth.uid()%' or coalesce(with_check, '') like '%auth.uid()%');
`;

const file = path.join(os.tmpdir(), "vanta-clerk-auth-proof.sql");
fs.writeFileSync(file, sql);
spawnSync(psql, [adminUrl, "-v", "ON_ERROR_STOP=1", "-c", `drop database if exists ${database}`], {
  stdio: "inherit",
});
const created = spawnSync(
  psql,
  [adminUrl, "-v", "ON_ERROR_STOP=1", "-c", `create database ${database}`],
  { stdio: "inherit" }
);
if (created.status !== 0) process.exit(created.status ?? 1);
const ran = spawnSync(psql, [proofUrl, "-v", "ON_ERROR_STOP=1", "-f", file], { stdio: "inherit" });
spawnSync(psql, [adminUrl, "-c", `drop database if exists ${database} with (force)`], { stdio: "inherit" });
process.exit(ran.status ?? 1);
