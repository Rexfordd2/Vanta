-- Fresh databases have no movement_profiles rows. The next migration seeds
-- fault_definitions that reference these four Phase 1 movement ids. Hosted
-- projects already had the rows from application provisioning before that
-- catalog migration ran. This file only inserts the missing parents.
-- Idempotent. Do not apply it out of order to a hosted project whose
-- migration history already passed 20260731064328.

insert into public.movement_profiles (
  id, name, categories, description, athlete_prompt, phase, is_active
) values
  (
    'first-step-acceleration',
    'First-Step Acceleration',
    array['speed', 'power']::public.movement_category[],
    'First-step acceleration from a static start.',
    'Stay low. Push out. Win the first step.',
    1,
    true
  ),
  (
    'sprint-mechanics',
    'Sprint Mechanics',
    array['speed']::public.movement_category[],
    'Sprint mechanics over a short run.',
    'Run tall. Strike under. Keep rhythm.',
    1,
    true
  ),
  (
    'basic-jump-takeoff',
    'Basic Jump Takeoff',
    array['power']::public.movement_category[],
    'Basic jump takeoff.',
    'Own the load. Sweep and punch. Finish tall.',
    1,
    true
  ),
  (
    'landing-mechanics',
    'Landing Mechanics',
    array['power', 'stability']::public.movement_category[],
    'Landing mechanics.',
    'Stick the landing. Absorb through your hips.',
    1,
    true
  )
on conflict (id) do nothing;
