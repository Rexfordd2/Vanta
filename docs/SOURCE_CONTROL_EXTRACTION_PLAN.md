# Source Control Extraction Plan

Purpose: extract reviewable commits from the dirty safety branch without mixing unrelated changes.

## Commit 1: secret/env protection

- `.gitignore`
- Env templates only
- No secure env files

## Commit 2: beta verification docs/scripts

- Launch/smoke scripts that are reusable
- Docs that reflect verified staging status
- No app behavior changes

## Commit 3: Supabase migrations

- `supabase/migrations/20260427223000_coach_comments.sql`
- `supabase/migrations/20260429181000_challenge_attempts.sql`
- Any other already-applied staging migration only if confirmed

## Commit 4: Just Lift source

- Game-mode source files
- Challenge attempt repository
- Replay/leaderboard utilities
- Just Lift UI files
- Related tests only

## Commit 5: closed-beta hardening

- Readiness/launch status
- Invite hardening
- Upload validation
- Coach comments/reporting hardening
- Related tests only

## Do not touch yet

- Deleted tracked files:
  - `src/app/supabase-todos/page.tsx`
  - `src/utils/supabase/client.ts`
  - `src/utils/supabase/middleware.ts`
  - `src/utils/supabase/server.ts`
- Broad auth/middleware/supabase type files unless tied to a specific reviewed commit
- Temporary triage artifacts
- Secure env files
