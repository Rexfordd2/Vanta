-- Proves the rollback restores the old hole, then the caller reapplies the lock.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('12121212-1212-4212-8212-121212121212', 'rehearsal-rollback@example.com', '{"role":"coach"}', '{}', now(), now());

insert into public.profiles (id, role, email, full_name)
values ('12121212-1212-4212-8212-121212121212', 'coach', 'rehearsal-rollback@example.com', 'Rollback Coach');

insert into public.coach_profiles (id)
values ('12121212-1212-4212-8212-121212121212');

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'rollback', 'self-insert returns after rollback',
  case when detail = 'ok' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '12121212-1212-4212-8212-121212121212',
    '{"sub":"12121212-1212-4212-8212-121212121212","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb,
    $sql$insert into public.team_coaches (team_id, coach_id, role, is_active)
      values ('dddddddd-dddd-4ddd-8ddd-dddddddddd0d', auth.uid(), 'assistant', true)
      returning 'ok'$sql$
  ) as detail
) s;
