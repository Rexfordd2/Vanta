-- Before/after checks for the anon SECURITY DEFINER revoke. Run with psql -v newtab=<name>.
\set ON_ERROR_STOP 0
\echo '--- acl'
select proname, proacl from pg_proc where proname in ('current_user_role','is_team_coach','is_team_athlete','is_assigned_athlete','is_shared_team_coach','rls_auto_enable') order by 1;
\echo '--- anon calls each function directly (expect permission denied after fix)'
set role anon;
select public.current_user_role();
select public.is_team_coach('11111111-1111-1111-1111-111111111111');
select public.is_team_athlete('11111111-1111-1111-1111-111111111111');
select public.is_assigned_athlete('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select public.is_shared_team_coach('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
\echo '--- anon reads teams table (expect 0 rows, no error)'
select count(*) as anon_team_rows from public.teams;
reset role;
\echo '--- coach signed in reads teams (expect 1)'
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; set request.jwt.claims = '{"app_metadata":{"role":"coach"}}';
select count(*) as coach_team_rows from public.teams;
select public.current_user_role() as coach_role, public.is_assigned_athlete('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') as assigned;
\echo '--- athlete signed in reads teams (expect 1)'
set request.jwt.claim.sub = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
select count(*) as athlete_team_rows from public.teams;
\echo '--- authenticated calls rls_auto_enable directly'
select public.rls_auto_enable();
reset role; reset request.jwt.claim.sub; reset request.jwt.claims;
\echo '--- event trigger still turns on RLS for a new table created by postgres'
set role postgres;
create table public.:newtab (id int);
select relname, relrowsecurity from pg_class where relname = :'newtab';
reset role;
