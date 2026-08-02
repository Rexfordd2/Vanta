-- ─────────────────────────────────────────────────────────────────────────────
-- Migration: enforce invitation-bound athlete roster links
--
-- Security invariant:
--   A normal authenticated coach must never directly insert an arbitrary
--   athlete into public.team_athletes, even when they coach the destination
--   team. Roster relationships are created only by the invitation-acceptance
--   server path (service role), after invitation validation.
--
-- Changes:
--   1. Drop vulnerable INSERT policy team_athletes_insert_team_coach.
--   2. Keep SELECT unchanged (athlete self + team coaches).
--   3. Restrict UPDATE so coaches may only toggle non-identity fields;
--      identity mutation is blocked by trigger.
--   4. Explicitly deny DELETE for authenticated (no DELETE policy).
--   5. Confirm unique (team_id, athlete_id) remains in place.
--
-- Rollback note (manual only — do NOT restore the vulnerable INSERT policy):
--   Re-evaluate product requirements before re-introducing any authenticated
--   INSERT path. Prefer invitation acceptance via service-role server code.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) Remove arbitrary coach attach capability
drop policy if exists "team_athletes_insert_team_coach" on public.team_athletes;

-- No INSERT policy for authenticated/anon. Service role bypasses RLS and is
-- used exclusively by acceptInviteAction after invitation validation.

-- 2) Tighten UPDATE: coaches may update rows on teams they coach, but identity
--    columns are immutable via trigger below.
drop policy if exists "team_athletes_update_team_coach" on public.team_athletes;
create policy "team_athletes_update_team_coach"
on public.team_athletes
for update
to authenticated
using (public.is_team_coach(team_id))
with check (public.is_team_coach(team_id));

-- 3) Immutable team_id / athlete_id after insert
create or replace function public.prevent_team_athletes_identity_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.team_id is distinct from old.team_id
     or new.athlete_id is distinct from old.athlete_id then
    raise exception 'team_athletes identity columns are immutable'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_team_athletes_identity_mutation
  on public.team_athletes;
create trigger prevent_team_athletes_identity_mutation
before update on public.team_athletes
for each row
execute function public.prevent_team_athletes_identity_mutation();

comment on function public.prevent_team_athletes_identity_mutation() is
  'Blocks UPDATE that swaps team_id or athlete_id on roster relationships.';

-- 4) Unique relationship constraint already exists as unique (team_id, athlete_id)
--    on table creation. Re-assert idempotently without renaming.
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'team_athletes'
      and c.contype = 'u'
      and pg_get_constraintdef(c.oid) ilike '%team_id%athlete_id%'
  ) then
    alter table public.team_athletes
      add constraint team_athletes_team_id_athlete_id_key unique (team_id, athlete_id);
  end if;
end $$;

-- 5) Document SELECT remains athlete-or-team-coach (unchanged)
comment on table public.team_athletes is
  'Athlete roster membership. Inserts are invitation-bound via server service-role acceptance; authenticated clients cannot INSERT.';
