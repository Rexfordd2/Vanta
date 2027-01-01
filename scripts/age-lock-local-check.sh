#!/usr/bin/env bash
# Builds a throwaway local Postgres 16 database from supabase/tests/local_supabase_shim.sql
# plus every migration, then runs supabase/tests/age_lock_checks.sql against it.
# Never points at the Vanta project. Needs psql and a local server you can create databases on.
# Usage: PGHOST=/tmp/pgsock PGPORT=54329 PGUSER=postgres scripts/age-lock-local-check.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${AGE_LOCK_DB:-vanta_age_lock_check}"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
psql -X -q -c "drop database if exists $DB" -c "create database $DB"
"${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/tests/local_supabase_shim.sql" >/dev/null 2>&1
for f in "$ROOT"/supabase/migrations/*.sql; do
  case "$f" in
    *seed_analysis_fault_cue_catalog*)
      # The live catalog seeds movement_profiles outside migrations; stub the four ids the seed references.
      "${PSQL[@]}" -d "$DB" -c "insert into public.movement_profiles (id, name, categories, description, athlete_prompt, phase)
        select x, x, array[(select min(e) from unnest(enum_range(null::public.movement_category)) e)], 'stub', 'stub', 1
        from unnest(array['basic-jump-takeoff','first-step-acceleration','landing-mechanics','sprint-mechanics']) x
        on conflict do nothing" ;;
  esac
  "${PSQL[@]}" -d "$DB" -f "$f" >/dev/null
done
"${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/tests/age_lock_checks.sql" 2>&1 | sed 's/^psql:[^ ]* WARNING:  //'
psql -X -q -c "drop database $DB"
