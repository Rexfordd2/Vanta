-- Isolated from the Clerk identity migration.
-- Do not apply to production without explicit founder authorization.
--
-- teams_update_team_coach lets any active team coach update every column,
-- including owner_coach_id. No earlier trigger protects that field.
-- Membership checks use team_coaches, not owner_coach_id, so this does not
-- by itself grant private-video access. It does let a coach rewrite the
-- ownership record the operator review relies on.
-- Name and settings updates stay allowed. Service-role and security-definer
-- writers, including enrollment, still set the owner.

create or replace function public.protect_team_owner()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  -- Unqualified current_user. pg_catalog.current_user parses as a column.
  v_end_user boolean := current_user in ('anon', 'authenticated', 'authenticator');
begin
  if not v_end_user then
    return new;
  end if;

  if new.owner_coach_id is distinct from old.owner_coach_id then
    raise exception 'team owner is immutable for this session'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_team_owner on public.teams;
create trigger protect_team_owner
before update on public.teams
for each row
execute function public.protect_team_owner();

comment on function public.protect_team_owner() is
  'End-user sessions cannot change teams.owner_coach_id. Other team columns stay editable by an active coach. service_role and security-definer owners bypass this check.';

revoke all on function public.protect_team_owner() from public, anon, authenticated;
