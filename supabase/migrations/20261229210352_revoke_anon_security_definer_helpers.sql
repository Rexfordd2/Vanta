-- Close Supabase security lint 0028 (anon_security_definer_function_executable).
--
-- These SECURITY DEFINER helpers were callable by signed-out visitors through
-- /rest/v1/rpc/<name>, because Postgres grants EXECUTE to PUBLIC by default and
-- Supabase also grants it to anon.
--
-- The five team/role helpers back RLS policies that are all scoped to the
-- `authenticated` role (plus storage.objects policies, also `authenticated`),
-- so signed-in access is kept. Signed-out visitors never need them: auth.uid()
-- and auth.jwt() are empty for anon, so they could only ever return false/null.
--
-- rls_auto_enable() is the event-trigger function behind `ensure_rls`. It is
-- never meant to be called over the API. Event triggers fire without checking
-- EXECUTE, so revoking it from every API role leaves the trigger working.
-- It was created outside this repo's migrations, so the revoke is guarded.

revoke execute on function public.current_user_role() from public, anon;
revoke execute on function public.is_team_coach(uuid) from public, anon;
revoke execute on function public.is_team_athlete(uuid) from public, anon;
revoke execute on function public.is_assigned_athlete(uuid) from public, anon;
revoke execute on function public.is_shared_team_coach(uuid) from public, anon;

grant execute on function public.current_user_role() to authenticated, service_role;
grant execute on function public.is_team_coach(uuid) to authenticated, service_role;
grant execute on function public.is_team_athlete(uuid) to authenticated, service_role;
grant execute on function public.is_assigned_athlete(uuid) to authenticated, service_role;
grant execute on function public.is_shared_team_coach(uuid) to authenticated, service_role;

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end
$$;
