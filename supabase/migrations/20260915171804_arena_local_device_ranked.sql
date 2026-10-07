-- Rank on-device React timing after local_device exists on the enum.
-- arena_leaderboard_projection selects leaderboard_eligible, so it is dropped
-- and recreated unchanged around the generated-column rewrite.

drop view if exists public.arena_leaderboard_projection;

alter table public.arena_match_results
  drop column if exists leaderboard_eligible;

alter table public.arena_match_results
  add column leaderboard_eligible boolean
  generated always as (
    score is not null
    and measurement_class in (
      'camera_verified',
      'camera_estimated',
      'connected_hardware',
      'local_device'
    )
  ) stored;

create view public.arena_leaderboard_projection
with (security_invoker = true) as
select
  r.id as result_id,
  r.match_id,
  m.game_slug,
  m.match_type,
  r.score,
  r.measurement_class,
  r.scoring_version,
  r.rules_version,
  r.comparable_key,
  r.leaderboard_eligible,
  r.completed_at,
  p.final_rank
from public.arena_match_results r
join public.arena_matches m on m.id = r.match_id
join public.arena_match_players p
  on p.match_id = r.match_id
 and p.athlete_id = r.athlete_id;

comment on view public.arena_leaderboard_projection is
  'Invoker-secured score projection. No athlete ids, legal names, or video URLs.';

revoke all on public.arena_leaderboard_projection from anon;
grant select on public.arena_leaderboard_projection to authenticated;
