-- Scratch-Postgres fixture for 20261229210000_revoke_anon_security_definer_helpers.sql.
-- Mimics Supabase roles, auth.uid()/auth.jwt(), the six live function bodies and
-- the ensure_rls event trigger. Run as a superuser on a throwaway local cluster only.
-- Never run against the Vanta project.
create role postgres login createrole;  -- non-superuser owner, as on Supabase
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant anon, authenticated, service_role to postgres;
grant all on schema public to postgres;
grant usage on schema public to anon, authenticated, service_role;
create schema auth authorization postgres;
grant usage on schema auth to anon, authenticated, service_role;
set role postgres;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create type public.user_role as enum ('athlete','coach','admin');
create table public.teams (id uuid primary key, name text);
create table public.team_coaches (team_id uuid, coach_id uuid, is_active boolean default true);
create table public.team_athletes (team_id uuid, athlete_id uuid, is_active boolean default true);
alter table public.teams enable row level security;
grant select on public.teams, public.team_coaches, public.team_athletes to anon, authenticated;
-- live definitions
CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$ select case when auth.jwt() -> 'app_metadata' ->> 'role' in ('athlete','coach','admin') then (auth.jwt() -> 'app_metadata' ->> 'role')::public.user_role else null end $f$;
CREATE OR REPLACE FUNCTION public.is_team_coach(target_team_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$ select exists(select 1 from public.team_coaches tc where tc.team_id = target_team_id and tc.coach_id = auth.uid() and tc.is_active) $f$;
CREATE OR REPLACE FUNCTION public.is_team_athlete(target_team_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$ select exists(select 1 from public.team_athletes ta where ta.team_id = target_team_id and ta.athlete_id = auth.uid() and ta.is_active) $f$;
CREATE OR REPLACE FUNCTION public.is_assigned_athlete(target_athlete_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$ select exists(select 1 from public.team_coaches tc join public.team_athletes ta on ta.team_id = tc.team_id where tc.coach_id = auth.uid() and tc.is_active and ta.is_active and ta.athlete_id = target_athlete_id) $f$;
CREATE OR REPLACE FUNCTION public.is_shared_team_coach(target_coach_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$ select exists(select 1 from public.team_coaches self_tc join public.team_coaches target_tc on target_tc.team_id = self_tc.team_id where self_tc.coach_id = auth.uid() and target_tc.coach_id = target_coach_id and self_tc.is_active and target_tc.is_active) $f$;
CREATE OR REPLACE FUNCTION public.rls_auto_enable() RETURNS event_trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $f$ DECLARE cmd record; BEGIN FOR cmd IN SELECT * FROM pg_event_trigger_ddl_commands() WHERE command_tag IN ('CREATE TABLE','CREATE TABLE AS','SELECT INTO') AND object_type IN ('table','partitioned table') LOOP
  IF cmd.schema_name = 'public' THEN EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity); END IF; END LOOP; END; $f$;
grant execute on function public.current_user_role(), public.is_team_coach(uuid), public.is_team_athlete(uuid), public.is_assigned_athlete(uuid), public.is_shared_team_coach(uuid), public.rls_auto_enable() to anon, authenticated, service_role;
create policy teams_select on public.teams for select to authenticated using (public.is_team_coach(id) or public.is_team_athlete(id));
insert into public.teams values ('11111111-1111-1111-1111-111111111111','Alpha'),('22222222-2222-2222-2222-222222222222','Beta');
insert into public.team_coaches values ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
insert into public.team_athletes values ('11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
reset role;
create event trigger ensure_rls on ddl_command_end execute function public.rls_auto_enable();
