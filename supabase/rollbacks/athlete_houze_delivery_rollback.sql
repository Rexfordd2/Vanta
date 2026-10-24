-- Rollback for the Vanta Houze enrollment and delivery migrations.
-- Do not place this file in supabase/migrations. Do not run it against
-- Athlete Houze Neon, the isolated QA database, or a Vanta database that
-- already holds integration rows.
--
-- Production order:
-- 1. Release the Houze receiver that accepts performance.assessment.completed.
--    source_app is unconstrained text; no Houze table is added for Vanta.
-- 2. Apply 20261022140000_athlete_houze_enrollments.sql and then
--    20261022180000_athlete_houze_delivery_outbox.sql on an isolated database
--    and run npm run test:houze-rls.
-- 3. Apply those two files, in that order, to the Vanta production database.
--    Both are new tables. Neither rewrites captures, analyses, or accounts.
-- 4. Set server-only ATHLETE_HOUZE_REPORT_URL, the source HMAC, and
--    HOUZE_RECOVERY_SECRET or CRON_SECRET. Confirm the scheduler invoked
--    GET /api/internal/houze-outbox. An unwired route is not recovery.
-- 5. Enable sender traffic only after that invocation succeeds.
--
-- This script refuses while any enrollment or outbox row exists.

do $$
declare
  enrollments bigint := 0;
  deliveries bigint := 0;
begin
  if to_regclass('public.athlete_houze_enrollments') is not null then
    select count(*) into enrollments from public.athlete_houze_enrollments;
  end if;
  if to_regclass('public.athlete_houze_delivery_outbox') is not null then
    select count(*) into deliveries from public.athlete_houze_delivery_outbox;
  end if;
  if enrollments + deliveries > 0 then
    raise exception 'REFUSE: Houze integration rows exist (enrollments %, deliveries %). Disable the sender and keep the tables.', enrollments, deliveries;
  end if;
end $$;

drop table if exists public.athlete_houze_delivery_outbox;
drop table if exists public.athlete_houze_enrollments;
