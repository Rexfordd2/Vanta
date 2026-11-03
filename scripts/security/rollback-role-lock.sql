-- Rollback for 20261102194500_lock_profile_role_and_team_membership.sql.
-- Do not apply this file to production unless the founder has approved a rollback.
-- It restores the previous role source and the client self-insert policy.
-- It does not delete profiles, memberships, or Auth users.

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.profiles
  where id = auth.uid()
$$;

drop trigger if exists protect_profile_role on public.profiles;
drop function if exists public.protect_profile_role();

drop trigger if exists prevent_team_coaches_membership_mutation on public.team_coaches;
drop function if exists public.prevent_team_coaches_membership_mutation();

drop policy if exists "team_coaches_insert_team_coach" on public.team_coaches;
create policy "team_coaches_insert_team_coach"
on public.team_coaches
for insert
to authenticated
with check (
  public.is_team_coach(team_id)
  or (
    coach_id = auth.uid()
    and public.current_user_role() = 'coach'
  )
);
