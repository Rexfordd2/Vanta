# Game Modes Post-Launch Monitoring

- **Beta URL:** https://vanta-beta.vercel.app
- **Deployed branch:** `release/video-bpm-final-pass`
- **Feature flag:** `NEXT_PUBLIC_ENABLE_GAME_MODE=true`
- **Cadence:** Run first-24-hour checks below, then daily monitoring through beta week 1.

---

## First 24-hour checks

Complete within 24 hours of launch (or after any hotfix redeploy):

- [ ] `GET /api/health` returns 200 with expected `appVersion` (matches deployed commit).
- [ ] `GET /api/launch/status` shows `demoMode: false` and `configuredAppOrigin: https://vanta-beta.vercel.app`.
- [ ] Game-mode routes load without redirect to `/app`:
  - `/app/game-modes`
  - `/app/game-modes/just-lift`
  - `/app/game-modes/apocalyptic-training`
  - `/app/game-modes/athletic-trials`
- [ ] One full game attempt completes: start attempt → capture/upload → processing → `/app/game-modes/result/[attemptId]`.
- [ ] Legacy `/app/grade` flow still lands on `/app/result/[repId]`.
- [ ] Cross-athlete attempt result URL shows unavailable state (no data leak).
- [ ] No spike in Vercel 5xx on game-mode or grading routes.
- [ ] `challenge_attempts` rows appear for new attempts (see Supabase checks below).

---

## Vercel deployment and log checks

**Dashboard:** Vercel → Project → Deployments → production deployment for `vanta-beta`.

| Check | What to verify |
|-------|----------------|
| Deployment SHA | Matches intended release commit (e.g. `976af34` or newer documented in launch notes). |
| Env vars | `NEXT_PUBLIC_ENABLE_GAME_MODE=true`, `INTERNAL_REP_VIDEO_PIPELINE_SECRET` set, `NEXT_PUBLIC_APP_URL=https://vanta-beta.vercel.app`. |
| Function logs | Filter 5xx on `/api/analyze`, rep pipeline server actions, game-mode pages. |
| Build logs | No failed or rolled-back production promote after launch. |

**Error patterns to watch:**

- `stamp failed` / `invalid input value for enum analysis_status` — schema drift; apply pending migrations.
- `INTERNAL_REP_VIDEO_PIPELINE_SECRET` missing or 401 on pipeline callbacks — grading stalls.
- Redirect loops on `/app/game-modes*` with flag enabled — flag or middleware misconfiguration.
- Spike in `permission denied` from Supabase client — RLS regression on `challenge_attempts` or `rep_captures`.

---

## Supabase `challenge_attempts` checks

Run in Supabase SQL Editor (read-only diagnostics) or via `node scripts/challenge-attempts-rls-smoke.mjs` with `.env.production.secure` loaded.

```sql
-- Table exists and RLS is on
SELECT relname, relrowsecurity
FROM pg_class
WHERE relname = 'challenge_attempts';

-- Recent attempts (last 24h)
SELECT id, athlete_id, game_mode_slug, challenge_slug, status, rep_capture_id, created_at
FROM public.challenge_attempts
ORDER BY created_at DESC
LIMIT 20;

-- Orphaned pending attempts (no rep linked after 1h) — informational, not always a bug
SELECT id, athlete_id, status, created_at
FROM public.challenge_attempts
WHERE status = 'pending' AND rep_capture_id IS NULL
  AND created_at < now() - interval '1 hour';
```

**Policies to confirm exist:** `challenge_attempts_select`, `challenge_attempts_insert_self`, `challenge_attempts_update_self`.

**Indexes to confirm:** `challenge_attempts_athlete_created_idx`, `challenge_attempts_athlete_slug_idx`, `challenge_attempts_rep_analysis_idx`.

---

## Processing pipeline checks

- [ ] Upload from game attempt reaches `/app/processing/[repId]`.
- [ ] `rep_captures.analysis_status` progresses beyond `queued` (e.g. `uploaded` → `grading` → `graded`).
- [ ] Pipeline secret authenticated callbacks succeed (no sustained 401 in Vercel logs for internal pipeline routes).
- [ ] Result redirect from processing uses game-mode path when `attemptId` is linked: `/app/game-modes/result/[attemptId]`.

**Manual probe:** Complete one short clip upload from a game attempt screen; poll `rep_captures` for the linked `rep_capture_id`.

---

## Game attempt completion checks

| Step | Expected |
|------|----------|
| Start attempt | URL `/app/game-modes/attempt/[attemptId]`; row in `challenge_attempts`. |
| Launch capture | Lands on `/app/grade` with attempt context preserved. |
| Upload | Progress UI; redirect to processing. |
| Grading | Terminal status `graded` / `completed` / `needs_review`. |
| Result | `/app/game-modes/result/[attemptId]` with evidence state, score breakdown, personal best, and private same-challenge attempt history. |
| Refresh | Result page state preserved. |

---

## Production smoke commands

Copy `.env.production.secure.example` → `.env.production.secure` (gitignored) and fill placeholders from Vercel/Supabase dashboards. Never commit real secrets.

### General production athlete flow (Playwright)

```powershell
# Optional override; default is https://vanta-beta.vercel.app when unset
$env:PRODUCTION_BASE_URL = "https://vanta-beta.vercel.app"
npm run test:e2e:production
```

Results: `tmp/production-smoke-result.json` (upload, grading, metronome/Spotify when game mode on, cross-user denial).

**Requires:** `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` in `.env.production.secure` or shell; video fixture `tmp/e2e-valid-short.mp4`.

### Game modes route + full attempt flow

If `tmp/game-modes-beta-smoke.mjs` is present locally (operator script, not shipped in repo):

```powershell
node tmp/game-modes-beta-smoke.mjs
```

Covers: sign-in, all game-mode routes, `/app/grade`, start attempt, launch capture, upload, processing, `/app/game-modes/result/[attemptId]`.

Results: `tmp/game-modes-beta-smoke-result.json`.

### Staging-style HTTP smoke (no browser)

```powershell
$env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
npm run smoke:staging
node scripts/challenge-attempts-rls-smoke.mjs
```

### RLS-only (no Playwright)

```powershell
node scripts/challenge-attempts-rls-smoke.mjs
```

Loads `.env.production.secure` then `.env.preview.secure` (production wins for overlapping keys).

---

## Rollback instructions

**Fast UI rollback (recommended first):**

1. Set `NEXT_PUBLIC_ENABLE_GAME_MODE=false` in Vercel production env.
2. Redeploy or promote last known-good deployment.
3. Verify `/app/game-modes*` redirects to `/app` and nav item is hidden.
4. Re-run `/app/grade` smoke — must still pass.

**Do not drop** `challenge_attempts` table on rollback; migration is non-destructive. Existing attempt rows remain for a future re-enable.

**Code rollback:** Vercel → Deployments → promote previous production deployment. Record SHA in `docs/STAGING_SMOKE_RESULTS.md` or daily log.

See also: `docs/game-modes-beta-launch-checklist.md` (rollback section), `docs/BETA_ROLLBACK_PLAN.md`.

---

## Manual verification owners

| Area | Who | Action |
|------|-----|--------|
| Deploy + env | Operator / release owner | Confirm Vercel SHA, game-mode flag, pipeline secret. |
| DB schema + RLS | Operator with Supabase access | SQL Editor spot checks or `challenge-attempts-rls-smoke.mjs`. |
| Full attempt flow | QA or operator | One real upload per mode family after deploy. |
| Mobile capture | Beta athlete or operator | iPhone Safari upload from game attempt (not automated in Playwright). |
| Cohort feedback | Coach lead | First-session usability notes within 24h. |

---

## Related docs

- `docs/game-modes-beta-launch-checklist.md` — launch and migration steps
- `docs/BETA_MONITORING_CHECKLIST.md` — broader closed-beta daily checks
- `.env.production.secure.example` — production smoke env template
- `docs/deployment/SECRET_ROTATION_CHECKLIST.md` — if secrets were exposed
