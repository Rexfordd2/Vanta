# Game Modes Beta Launch Checklist

## Pre-deploy checklist

- Branch contains the approved game-mode beta hardening changes only.
- `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` pass locally.
- No secrets are committed; `.env.example` remains placeholder-only.
- `NEXT_PUBLIC_ENABLE_GAME_MODE` is documented in deployment docs.
- `tmp/` artifacts are ignored and excluded from release packaging.

## Supabase migration step

1. **Preferred:** apply via linked CLI once DB access works:
   ```bash
   supabase link --project-ref <ref>
   supabase db push --linked
   ```
   Migration file: `supabase/migrations/20260601173000_training_games_beta_schema.sql`

2. **Verify** table and security in beta DB (SQL Editor or `node scripts/challenge-attempts-rls-smoke.mjs`):
   - table exists: `public.challenge_attempts`
   - RLS enabled
   - policies exist: `challenge_attempts_select`, `challenge_attempts_insert_self`, `challenge_attempts_update_self`
   - indexes exist:
     - `challenge_attempts_athlete_created_idx`
     - `challenge_attempts_athlete_slug_idx`
     - `challenge_attempts_rep_analysis_idx`

### Migration history (CLI vs SQL Editor)

- **SQL Editor** can verify schema or manually run migration SQL, but it does **not** record entries in Supabase CLI migration history (`supabase_migrations.schema_migrations`).
- **Do not** treat SQL Editor as the way to keep CLI migration history in sync.
- **Preferred path:** `supabase db push --linked` once linked project credentials and network access work.
- **If schema already exists but CLI history is out of sync** (e.g. table present after SQL Editor apply, but `db push` wants to re-apply):
  1. Confirm objects match the migration file (no drift).
  2. Use Supabase migration repair: `supabase migration repair --status applied <version>` for the applied migration timestamp, then `supabase db push --linked` for any newer pending migrations.
  3. Document the repair in operator notes; do not re-run destructive DDL blindly.
- **Connection timeout / missing DB password locally** does not mean production schema is wrong — verify live DB via SQL Editor or smoke scripts, then fix local `supabase link` / pooler credentials separately.

## Required environment variables

- `NEXT_PUBLIC_ENABLE_GAME_MODE=true`
- `NEXT_PUBLIC_APP_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `INTERNAL_REP_VIDEO_PIPELINE_SECRET`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

## Feature flag instructions

- **Enable beta:** set `NEXT_PUBLIC_ENABLE_GAME_MODE=true` and deploy.
- **Disable beta:** set `NEXT_PUBLIC_ENABLE_GAME_MODE=false` (or unset) and deploy.
- With flag disabled:
  - game-mode nav item must be hidden
  - `/app/game-modes*` routes must redirect safely to `/app`

## Deploy step

1. Merge/release this branch to the beta deployment target.
2. Ensure required env vars are set in beta environment.
3. Apply migration file in the beta Supabase project.
4. Trigger deployment.
5. Run post-deploy smoke test checklist below.

## Post-deploy smoke test (automated)

With `.env.production.secure` populated from `.env.production.secure.example` (gitignored):

```powershell
$env:PRODUCTION_BASE_URL = "https://vanta-beta.vercel.app"
npm run test:e2e:production
```

Game modes routes + full attempt flow (local operator script when available):

```powershell
node tmp/game-modes-beta-smoke.mjs
```

See `docs/game-modes-post-launch-monitoring.md` for commands, artifacts, and daily checks.

## Post-deploy smoke test (manual)

1. Sign in as an athlete test user.
2. Navigate to `/app/game-modes`.
3. Open each mode page:
   - `/app/game-modes/just-lift`
   - `/app/game-modes/apocalyptic-training`
   - `/app/game-modes/athletic-trials`
4. Open a challenge detail page from any mode.
5. Start a challenge attempt.
6. Launch capture/upload from the attempt screen.
7. Complete capture or upload and verify arrival at `/app/processing/[repId]`.
8. Wait for completion and verify redirect to `/app/game-modes/result/[attemptId]`.
9. On result page, verify:
   - score breakdown renders
   - personal best card renders
   - private same-challenge attempt history renders
10. Verify legacy path still works:
   - complete a normal `/app/grade` flow
   - confirm redirect to `/app/result/[repId]`
11. Verify cross-user access control:
   - open another athlete’s `attemptId` result URL
   - confirm unavailable/error state with no data leak
12. Verify disabled-flag behavior in a non-beta env:
   - `NEXT_PUBLIC_ENABLE_GAME_MODE=false` (or unset)
   - game-mode nav hidden and direct `/app/game-modes*` routes redirect to `/app`

## Rollback plan

1. Set `NEXT_PUBLIC_ENABLE_GAME_MODE=false`.
2. Redeploy.
3. Re-run smoke checks for `/app`, `/app/grade`, `/app/processing/[repId]`, `/app/result/[repId]`.
4. Keep migration in place (non-destructive rollback).

## Known beta limitations

- Arcade history is athlete-scoped and same-challenge only; it is not a population leaderboard.
- Population percentile is intentionally unavailable until a real reference cohort and validation method exist.
- Some category rows may show `Not enough data` when upstream metrics are unavailable.
- Attempts can remain pending if a user leaves before linking a rep; UI supports resume and communicates pending state.
