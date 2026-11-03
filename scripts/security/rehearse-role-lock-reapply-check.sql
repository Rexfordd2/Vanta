insert into rehearsal.results (phase, check_name, outcome, detail)
select 'reapplied', 'self-insert denied again',
  case when detail like '42501:%' then 'pass' else 'fail' end, detail
from (
  select rehearsal.exec_as(
    '12121212-1212-4212-8212-121212121212',
    '{"sub":"12121212-1212-4212-8212-121212121212","role":"authenticated","app_metadata":{"role":"coach"}}'::jsonb,
    $sql$insert into public.team_coaches (team_id, coach_id, role, is_active)
      values ('cccccccc-cccc-4ccc-8ccc-cccccccccc0c', auth.uid(), 'assistant', true)
      returning 'ok'$sql$
  ) as detail
) s;

insert into rehearsal.results (phase, check_name, outcome, detail)
select 'reapplied', 'clerk schema still absent',
  case when to_regnamespace('vanta_identity') is null then 'pass' else 'fail' end, null;
