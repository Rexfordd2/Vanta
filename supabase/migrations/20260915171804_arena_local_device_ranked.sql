-- Rank on-device React timing after local_device exists on the enum.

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
