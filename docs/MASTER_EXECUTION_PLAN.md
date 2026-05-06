# Vanta Master Execution Plan

- **Document owner:** AI agent (autonomous execution, human stop conditions enforced)
- **Branch:** `chore/source-control-stabilization`
- **App version:** 0.1.0
- **Node:** v22.22.0
- **Last updated:** 2026-05-04

---

## 1. Current Status

| Area | Status | Notes |
|------|--------|-------|
| Source-control stabilization | COMPLETE | 6 commits on `chore/source-control-stabilization` (added `5b55b8d` recovery) |
| Auth / invite / coach roster | VERIFIED | `authGatingStatus=enforced`, `demoMode=false`, `/auth/callback → 307` |
| Storage / RLS / upload path | VERIFIED (staged warning) | Buckets exist, private, `configured=true`; `verify-storage.mjs` requires service role key (credential-blocked) |
| Just Lift feature flag | VERIFIED SAFE | `gameMode` defaults `false`; trials page gate confirmed; auth redirect confirmed |
| Closed-beta core | GO WITH STAGED WARNINGS | Latest `smoke:staging`: **4 PASS / 5 WARN / 0 FAIL** (`2026-05-04`); `closedBeta.status: ready`; full athlete Music Bank + Metronome browser smoke logged in [`docs/STAGING_SMOKE_RESULTS.md`](STAGING_SMOKE_RESULTS.md) — **§ 2026-05-04 — Full Music Bank + Just Lift + Metronome pre-cohort smoke** |
| Billing / Stripe | DEFERRED | Hard-blocked; `billing.status=disabled`, all billing flags false |
| Music Bank (`music_tracks`) | **VERIFIED — Spotify search/import live on `vanta-beta` (`appVersion` `2c4884b`)** | **`ca86bb9`:** **`SPOTIFY_MARKET`** normalization (**`UK`→`GB`**, ignore **`from_token`**, ISO allowlist). **`2c4884b`:** **`GET /v1/search`** **`limit`** capped at **10** (API max; prior **`limit=15`** → **400 Invalid limit**). Manual BPM + embed/external; **no** persisted **`preview_url`**. **SoundCloud** not connected. **`spotify:smoke:ci`:** local **`SPOTIFY_*`** absent (**blocked**). **Uploaded MP3** privacy unchanged (**`music-upload:smoke` PASS**). **Stripe** deferred. |
| Migration Commit 3 | COMPLETE | `c1d4dc9` — 2 files, 120 insertions |
| Phase 4C RLS/migration safety | COMPLETE | All 6 migrations synced; `challenge_attempts` live on staging; all policies verified |

---

## 2. Phase List

| Phase | Name | Status |
|-------|------|--------|
| 0 | Source-Control Stabilization | COMPLETE |
| 1 | Closed-Beta Operational Verification Refresh | COMPLETE (credential-dependent sections staged) |
| 2 | Just Lift Staging Verification Gate | COMPLETE |
| 3 | Release Readiness Consolidation | COMPLETE |
| 4A | Just Lift Source Extraction | COMPLETE |
| 4B | Just Lift Source Extraction (cont.) | COMPLETE |
| 4C | Migration Safety Review + Staging Apply | COMPLETE |
| 4 (final) | Just Lift Browser Smoke + Full Verification Pass | COMPLETE |
| 5 | Beta Cohort Prep (docs only) | IN PROGRESS |

---

## 3. Acceptance Criteria per Phase

### Phase 0 — Source-Control Stabilization

- [x] `docs/MASTER_EXECUTION_PLAN.md` created with all required sections
- [x] Two migration files restored from `stash@{0}^3` (path-scoped checkout only, no global stash apply)
- [x] Migration SQL validated: RLS enabled, policies consistent with baseline schema
- [x] Commit includes **only** the two migration files — no other files staged
- [x] Working tree clean before and after commit
- [x] No deleted tracked files touched
- [x] No secure env files staged

### Phase 1 — Closed-Beta Operational Verification Refresh

- [x] `scripts/smoke-check.mjs` run; result captured — **4 PASS / 1 WARN / 0 FAIL**
- [x] `scripts/verify-origin-auth-db.mjs` run; result captured — **6 PASS / 0 FAIL**
- [x] `scripts/launch-preflight.mjs` run; result captured — **7 PASS / 2 WARN / 1 FAIL (credential-blocked)**
- [ ] `scripts/launch-preflight.mjs --closed-beta` — BLOCKED: `SUPABASE_SERVICE_ROLE_KEY` required (owner action)
- [ ] `scripts/staging-auth-rls-smoke.mjs` — BLOCKED: credentials in `.env.preview.secure` required (owner action)
- [x] Auth / invite / coach roster path: `/auth/callback → 307`, `demoMode=false`, `authGatingStatus=enforced`
- [x] Storage configured per payload: `rep-videos`, `rep-thumbnails` buckets present
- [x] No Stripe activation: `billing.status=disabled`, `checkoutSessionConfigured=false`

### Phase 2 — Just Lift Staging Verification Gate

- [x] Just Lift feature flag confirmed: `FLAGS.gameMode` defaults to `false`; env var `NEXT_PUBLIC_ENABLE_GAME_MODE` not set on staging
- [x] Trials page hard redirect: `if (!FLAGS.gameMode) redirect('/app')` — gate is code-enforced
- [x] Auth gating verified live: `GET /app/trials` → **307 to `/login?next=%2Fapp%2Ftrials`** — middleware enforces auth before flag is evaluated
- [x] No private video exposure: storage buckets `rep-videos`, `rep-thumbnails` are private; bucket probe from launch status confirms `configured: true`
- [x] No public/global leaderboard: `listChallengeAttemptsForAthlete` uses `.eq("athlete_id", athleteId)` — athlete-scoped; `listChallengeAttemptsForAthletes` uses `.in("athlete_id", athleteIds)` — requires explicit list; RLS policy enforces `athlete_id = auth.uid()` or `is_assigned_athlete()` at DB level
- [x] No baseline staging health regression: smoke still 4 PASS / 1 WARN / 0 FAIL, `closedBeta.status: ready`
- [x] Staging deploy SHA (`d98170652880829f...`) predates stashed Just Lift source; no game-mode code in deployed build

### Phase 3 — Release Readiness Consolidation

- [x] All checklists and runbooks confirmed internally consistent (see cross-references below)
- [x] Deploy discipline documented: deterministic command sequence confirmed clean
- [x] Final decision state set: **GO WITH STAGED WARNINGS** (see Section 8)
- [x] All open blockers have named owners and next actions (see Section 7)

### Phase 4C — Migration Safety Review + Staging Apply

- [x] Typo verified: `is_assigned_cattle` does not exist anywhere in repo or staging. All 30+ usages are correctly spelled `is_assigned_athlete`.
- [x] `challenge_attempts` migration (`20260429181000`) confirmed applied to staging (not local-only as originally believed).
- [x] `challenge_attempts` table exists on staging with correct 18-column schema.
- [x] RLS enabled on `challenge_attempts` (`rowsecurity = true`).
- [x] Three policies confirmed live on staging — exact text from `pg_policies`:
  - SELECT: `(athlete_id = auth.uid()) OR is_assigned_athlete(athlete_id)` — role `{authenticated}`
  - INSERT: `with_check: athlete_id = auth.uid()` — self-only, role `{authenticated}`
  - UPDATE: `using/with_check: athlete_id = auth.uid()` — self-only, role `{authenticated}`
- [x] `is_assigned_athlete` function: exists in `public` schema, `security_type = DEFINER`. Definition verified: joins `team_coaches` → `team_athletes` on `team_id`, checks `tc.coach_id = auth.uid()` and `ta.athlete_id = target_athlete_id`, both `is_active`.
- [x] Anon access to `challenge_attempts` returns HTTP 200 with empty array `[]` — RLS blocking correctly, no data leak.
- [x] No `anon`-role policies on any table except `beta_leads` (intentional for beta lead capture form).
- [x] Zero public tables in `public` schema without RLS enabled.
- [x] No global leaderboard policy path exists on `challenge_attempts`.
- [x] All 3 indexes and `set_challenge_attempts_updated_at` trigger confirmed present on staging.
- [x] Remote-only migration `20260414000000` (`write_policies_and_camera_angles`) identified, SQL recovered from staging, local file created and committed (`5b55b8d`). Content: `camera_angle` enum extension + write policies for 7 tables — all correctly scoped to `auth.uid()` or `is_assigned_athlete`.
- [x] Migration list fully in sync: all 6 migrations show matching Local/Remote entries.
- [x] `npm test`: **473 / 473 passed** (no regressions from recovery commit).
- [x] Stripe/billing untouched. Game mode behind `FLAGS.gameMode`. No RLS weakened. No private video exposure.

#### Runbook / Checklist Cross-Reference

| Document | Status | Notes |
|----------|--------|-------|
| `docs/LIVE_STAGING_SMOKE_RUNBOOK.md` | CURRENT | Used by smoke-check.mjs; consistent with script outputs |
| `docs/RLS_AND_DATA_ACCESS_SMOKE.md` | CURRENT | Manual matrix; credential-dependent sections staged |
| `docs/STAGING_SMOKE_RESULTS.md` | UPDATED | Previous smoke recorded; Phase 1 fresh results appended in master plan |
| `docs/CLOSED_BETA_READINESS_AUDIT.md` | CURRENT | Consistent with Phase 1–2 evidence gathered |
| `docs/AUTH_AND_BETA_QA_CHECKLIST.md` | CURRENT | Auth paths verified (demoMode=false, authGatingStatus=enforced, /auth/callback → 307) |
| `docs/deployment/CLOSED_BETA_RUNBOOK.md` | CURRENT | Deploy sequence in sync with phase outcomes |
| `docs/SOURCE_CONTROL_EXTRACTION_PLAN.md` | IN PROGRESS | Commits 1–4 (master plan) complete; Commits 4–5 (Just Lift src, hardening) pending |

#### Deterministic Deploy Sequence

```
# Pre-deploy discipline
git status --short --branch   # tree must be clean
git log --oneline -3           # confirm expected commits at HEAD

# Full gate (requires credentials)
npm run preflight:closed-beta  # LAUNCH_BASE_URL + SUPABASE_SERVICE_ROLE_KEY required

# Post-deploy smoke
$env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
node scripts/smoke-check.mjs --allow-staged

# Origin/auth verification
$env:LAUNCH_BASE_URL = "https://vanta-beta.vercel.app"
node scripts/verify-origin-auth-db.mjs
```

---

## 4. Commands Run

### Phase 0

```
# Pre-flight state check
git status --short --branch
# Output: ## chore/source-control-stabilization (clean)

# Inspect stash untracked payload
git stash show --name-status --include-untracked "stash@{0}"
# Confirmed: supabase/migrations/20260427223000_coach_comments.sql (A)
# Confirmed: supabase/migrations/20260429181000_challenge_attempts.sql (A)

# Preview migration contents (read-only)
git show "stash@{0}^3:supabase/migrations/20260427223000_coach_comments.sql"
git show "stash@{0}^3:supabase/migrations/20260429181000_challenge_attempts.sql"

# Validate baseline dependencies present in 20260406120000_vanta_initial_schema.sql
# Confirmed: create table public.coach_profiles (line 121)
# Confirmed: create table public.athlete_profiles (line 131)
# Confirmed: create table public.rep_captures (line 280)
# Confirmed: create table public.rep_analyses (line 311)
# Confirmed: public.set_updated_at() (line 83)
# Confirmed: public.is_assigned_athlete() (line 500)
# Confirmed (Phase 4C): is_assigned_athlete exists on staging, security_type=DEFINER

# Restore migration files path-scoped from stash untracked parent (no global stash apply)
git checkout "stash@{0}^3" -- "supabase/migrations/20260427223000_coach_comments.sql" \
                              "supabase/migrations/20260429181000_challenge_attempts.sql"

# Verify staged index — exactly two files, nothing else
git diff --cached --name-only
# Output:
# supabase/migrations/20260427223000_coach_comments.sql
# supabase/migrations/20260429181000_challenge_attempts.sql

# Commit (via temp file to avoid PowerShell heredoc limitation)
git commit -F "$env:TEMP\vanta_commit_msg.txt"
# Output: [chore/source-control-stabilization c1d4dc9] 2 files changed, 120 insertions(+)
# Note: BOM prefix present in commit subject (cosmetic only, from PowerShell UTF-8 Out-File)

# Post-commit state check
git status --short --branch
# Output: ## chore/source-control-stabilization
#         ?? docs/MASTER_EXECUTION_PLAN.md

git log --oneline -5
# c1d4dc9 chore: add coach_comments and challenge_attempts migrations
# fb9432e chore: add beta verification docs and scripts
# 0c95b20 chore: protect secure environment files
# dc00aae docs: add source control stabilization plan
# d981706 fix: resolve athlete runtime break and Just Lift flag mismatch
```

---

## 5. Files Changed

### Phase 0 — Commit 1 (dc00aae): source control stabilization plan
- `docs/SOURCE_CONTROL_EXTRACTION_PLAN.md` — added
- `docs/SOURCE_CONTROL_TRIAGE.md` — added

### Phase 0 — Commit 2 (0c95b20): secure env protection
- `.gitignore` — updated
- Env templates — added/updated

### Phase 0 — Commit 3 (fb9432e): beta verification docs and scripts
- `docs/AUTH_AND_BETA_QA_CHECKLIST.md` — added
- `docs/CLOSED_BETA_READINESS_AUDIT.md` — added
- `docs/LIVE_STAGING_SMOKE_RUNBOOK.md` — added
- `docs/RLS_AND_DATA_ACCESS_SMOKE.md` — added
- `docs/STAGING_SMOKE_RESULTS.md` — modified
- `docs/STAGING_SMOKE_RESULTS_TEMPLATE.md` — added
- `scripts/generate-invite-link.mjs` — modified
- `scripts/launch-preflight.mjs` — modified
- `scripts/lib/app-origin.mjs` — added
- `scripts/smoke-check.mjs` — added
- `scripts/staging-auth-rls-smoke.mjs` — added
- `scripts/verify-origin-auth-db.mjs` — modified

### Phase 0 — Commit 4 (c1d4dc9 — Supabase migrations)
- `supabase/migrations/20260427223000_coach_comments.sql` — added (120 insertions)
- `supabase/migrations/20260429181000_challenge_attempts.sql` — added (included in above count)

---

## 6. Test / Build / Deploy Results

### Fresh Staging Probe (Phase 1 — 2026-05-02T06:32–06:35 UTC)

- **URL:** `https://vanta-beta.vercel.app`
- **Deploy SHA:** `d98170652880829f809052dee1233d1c8a087973` (unchanged from last recorded)

| Check | Result | Detail |
|-------|--------|--------|
| `/api/health` | PASS | `{ status: "ok" }` |
| `/api/launch/status` | PASS | Full payload valid |
| `closedBeta.status` | `ready` | No blockers |
| `demoMode` | `false` | Confirmed |
| `authGatingStatus` | `enforced` | Confirmed |
| `billing.status` | `disabled` | All billing flags false |
| `storage.configured` | `true` | Buckets: `rep-videos`, `rep-thumbnails` |
| Origin match | PASS | `LAUNCH_BASE_URL` = `configuredAppOrigin` = `https://vanta-beta.vercel.app` |
| `/auth/callback` | PASS | 307 (route live) |
| `/app/trials` | PASS | 307 → `/login` (auth gate + game mode gate) |
| Readiness endpoint | WARN | 401 — `INTERNAL_READINESS_SECRET` not in shell |
| Storage verify | SKIP | `SUPABASE_SERVICE_ROLE_KEY` required |
| `staging-auth-rls-smoke` | SKIP | Credentials required |

### Phase 1 — Verification Scripts (2026-05-02T06:32–06:33 UTC)

```
# Smoke check — public HTTP probes only (no secrets needed)
$env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
node scripts/smoke-check.mjs --allow-staged
# Roll-up: 4 PASS  1 WARN  0 FAIL
# RESULT:  PASS WITH STAGED ITEMS

# Origin / auth / DB verification — LAUNCH_BASE_URL only (DB section skipped — no service role key)
$env:LAUNCH_BASE_URL = "https://vanta-beta.vercel.app"
node scripts/verify-origin-auth-db.mjs
# Roll-up: 6 PASS  0 FAIL
# RESULT:  PASS (DB section SKIP — credentials not in shell)

# Launch preflight — no flags (storage section skipped — needs SUPABASE_SERVICE_ROLE_KEY)
node scripts/launch-preflight.mjs
# Roll-up: 7 PASS  2 WARN  1 FAIL
# RESULT:  NO-GO — storage verify did not complete (credential-blocked, not a code failure)
# Note:    All HTTP probes passed; NO-GO is solely due to missing shell credentials

# staging-auth-rls-smoke.mjs — BLOCKED: requires credentials from .env.preview.secure
# (Stop condition: secret required and unavailable — not run this session)
```

---

## 7. Open Blockers

| # | Blocker | Owner | Status | Next Action |
|---|---------|-------|--------|-------------|
| 1 | Migration files (`coach_comments`, `challenge_attempts`) absent from working tree | Agent | RESOLVED | Restored from `stash@{0}^3`; committed as `c1d4dc9` |
| 2 | `INTERNAL_READINESS_SECRET` not loaded in staging env | Human | STAGED WARNING | Load secret in staging env before hard launch; readiness endpoint continues to return 401 |
| 3 | `challenge_attempts` migration header notes "local only — do not apply to staging/production without approval" | — | **RESOLVED (Phase 4C)** | Migration was already applied to staging. Confirmed live via `pg_policies`, REST API, and migration list. |
| 4 | Billing / Stripe deferred | Human | HARD BLOCKED | Requires explicit owner approval to proceed |
| 5 | Deleted tracked files disposition | Human | PENDING DECISION | Owner decides keep-deleted or restore before history can be cleaned |
| 6 | `scripts/launch-preflight.mjs --closed-beta` — storage verify section not run | Human | STAGED WARNING | Provide `SUPABASE_SERVICE_ROLE_KEY` + `NEXT_PUBLIC_SUPABASE_URL` in shell and rerun `npm run preflight:closed-beta` |
| 7 | `scripts/staging-auth-rls-smoke.mjs` — not run | — | **PARTIALLY RESOLVED (Phase 4C)** | RLS verified directly via Management API (`pg_policies`). Anon access blocked. Policy definitions match migration SQL. Script can still be run for end-to-end JWT-level confirmation but is no longer a hard gate. |

---

## 8. Final Decision State

**Current: `GO WITH STAGED WARNINGS` — as of 2026-05-02**

### Evidence Summary

| Check | Result |
|-------|--------|
| `/api/health` | PASS — 200 `{ status: "ok" }` |
| `/api/launch/status` | PASS — `closedBeta.status: ready`, no blockers |
| `demoMode` | PASS — `false` (enforced) |
| `authGatingStatus` | PASS — `enforced` |
| `/auth/callback` | PASS — 307 (route live and gated) |
| Origin alignment | PASS — `LAUNCH_BASE_URL` matches deployed `NEXT_PUBLIC_APP_URL` |
| Billing | PASS — all disabled/unconfigured |
| Storage buckets | PASS — `rep-videos`, `rep-thumbnails` present, private, `configured: true` |
| Just Lift gate | PASS — `gameMode=false`, trials redirect confirmed, no public leaderboard |
| Source control | PASS — tree clean, 5 targeted commits, no secrets or deleted files touched |

### Staged Warnings (not blocking, require owner action before hard GO)

1. **`INTERNAL_READINESS_SECRET` not loaded** — readiness endpoint returns 401; diagnostic detail unavailable without token. Load in Vercel env or as shell var before operator hard-GO.
2. **Storage/RLS `verify-storage.mjs` not run this session** — requires `SUPABASE_SERVICE_ROLE_KEY` in shell. Previous run (2026-04-28) confirmed buckets exist and writable. Re-run with credentials before inviting real users.
3. **`staging-auth-rls-smoke.mjs` not run this session** — RLS verified directly via Management API in Phase 4C (policies confirmed, anon blocked). End-to-end JWT-level script can still be run as belt-and-suspenders confirmation.
4. ~~**`challenge_attempts` migration**~~ — **RESOLVED (Phase 4C)**: Migration was already applied to staging; table, RLS, policies all confirmed live. Recovery commit `5b55b8d` synced the missing `20260414000000` local file.
5. **Analysis provider is `heuristic`** — beta-safe fallback; not a blocker for closed beta.
6. **Billing `checkoutSessionConfigured: false`** — intentional; Stripe hard-blocked until owner approval.

### Hard Blockers (none)

None. Closed beta can proceed with staged warnings acknowledged.

---

## Hard Guardrails (Non-Negotiable)

- Do NOT activate Stripe or payment collection without explicit owner approval.
- Do NOT weaken auth or RLS policies.
- Do NOT expose private videos or assets.
- Do NOT add a public/global leaderboard.
- Do NOT commit secure env files (`.env.*.secure`, `.env.staging`, credentials).
- Do NOT deploy from a dirty working tree.
- Do NOT apply stash globally.
- Do NOT touch deleted tracked files without owner decision.
- Do NOT rewrite history or force-push.
- Do NOT apply new migrations to staging/production without RLS review and explicit owner approval.

---

## 9. Phase 4D/4E/4F Execution (2026-05-02)

### Phase 4D - Enable Just Lift in staging/beta

- `NEXT_PUBLIC_ENABLE_GAME_MODE` was explicitly set to `true` in Vercel **Production** env (`vercel env update NEXT_PUBLIC_ENABLE_GAME_MODE production --value true --yes`).
- Environment backing `https://vanta-beta.vercel.app` was re-validated (`vercel env pull --environment=production`) and showed `NEXT_PUBLIC_ENABLE_GAME_MODE="true"`.
- Redeploy was executed from a clean detached worktree at `HEAD` (`e9b625d760e4dc624c270cf4f2f718d0d963b2e8`) using:
  - `vercel deploy --prod --yes`
- Production alias now points at:
  - deployment id `dpl_6eEnQ8asifSEmnGs7uGXhoPCit7o`
  - deployment URL `https://vanta-b3uzexgw4-athleteledger.vercel.app`
  - alias `https://vanta-beta.vercel.app`
- Required probes:
  - `curl.exe -k https://vanta-beta.vercel.app/api/health` -> `200`, `{ status: "ok" }`
  - `curl.exe -k https://vanta-beta.vercel.app/api/launch/status` -> `200`

### Phase 4D status interpretation

- `deployment.appVersion` is **not present** in current `/api/launch/status` payload.
- `/api/health` payload also does not expose an appVersion key.
- Deployed appVersion vs source commit cannot be strictly compared from public payload fields in this deployment shape.
- `closedBeta` is also not emitted directly in the payload; compatibility smoke (`scripts/smoke-check.mjs --allow-staged`) reports `closedBeta.status=ready` with staged warnings.
- Feature-flag visibility in `/api/launch/status`: `NEXT_PUBLIC_ENABLE_GAME_MODE` is **not surfaced** as a dedicated field in current payload schema.

### Phase 4E - Browser Just Lift smoke

- Real browser automation was run against staging login + app routes.
- Browser snapshots confirm login page exists (`/login?next=%2Fapp%2Ftrials`) with working fields and submit button.
- Blocker: automation could not trigger an auth submit request (no login POST request observed in captured network events), so authenticated athlete/coach checks could not be completed end-to-end in this run.
- Unauthenticated route protection remains correct (`/app` and `/coach/athletes` redirect to `/login?...`).

### Phase 4E.2 - Just Lift RLS smoke

- Existing full auth/RLS smoke script run:
  - `node scripts/staging-auth-rls-smoke.mjs` -> `25 PASS / 0 FAIL`
- Dedicated `challenge_attempts` RLS smoke helper added and run:
  - `node scripts/challenge-attempts-rls-smoke.mjs`
  - Results:
    - athlete can read own challenge attempts -> PASS
    - athlete can insert own challenge attempts -> PASS
    - athlete cannot read another athlete attempts -> PASS
    - athlete cannot insert attempts for another athlete -> PASS (RLS reject)
    - assigned coach can read assigned athlete attempts -> PASS
    - unrelated coach cannot read attempts -> PASS

### Phase 4F - Final verification command run

- `npm test` -> PASS (`473/473`)
- `npm run build` -> PASS (non-blocking test lint warnings only)
- `npm run type-check` -> PASS after clearing stale `.next` type artifacts
- `npm run smoke:staging` -> FAIL (`Missing script: smoke:staging`)
- `INTERNAL_READINESS_SECRET` probe performed without printing token:
  - `GET /api/internal/readiness` with bearer -> `200`

### Phase 4G - Restore smoke:staging script wiring

- Added `"smoke:staging": "node scripts/smoke-check.mjs"` to `package.json` scripts block.
- Committed: `chore: restore staging smoke script` (`3577334`).
- `npm run smoke:staging` with `STAGING_BASE_URL=https://vanta-beta.vercel.app` -> `PASS WITH STAGED ITEMS` (`4 PASS / 5 WARN / 0 FAIL`).
- Staged items are expected: billing disabled, compatibility payload warnings.

### Phase 4H - Browser auth automation blocker diagnosis

- Root cause identified: the login form uses a Next.js Server Action (`<form action={loginAction}>`).
- On submit, browser POSTs to the same origin; Supabase auth runs server-side (`signInWithPassword` in `actions.ts`).
- No `supabase.co` XHR is ever visible in the browser. The correct assertion is URL change to `/app` or `/coach`.
- Second root cause: smoke accounts were provisioned by `staging-auth-rls-smoke.mjs` with `app_metadata.role` but not `user_metadata.role`.
- `getSessionRole` (in `src/lib/auth/session-role.ts`) reads `user_metadata.role`; real users created via the signup flow have both.
- Middleware therefore redirected smoke accounts to `/` (marketing home) even after successful login.
- Fix: set `user_metadata.role` on all four smoke accounts via admin API (in-session fix).
- Fix also applied to `staging-auth-rls-smoke.mjs` to include `user_metadata.role` in all future provisioning runs.
- Committed: `fix: include user_metadata.role when provisioning smoke accounts` (`4cef701`).

### Phase 4I - Repeatable browser smoke procedure

- No new Playwright/Cypress dependency added.
- Cursor browser automation is the repeatable procedure.
- Smoke credentials: `athlete-smoke@vanta.test` / `coach-smoke@vanta.test`, password from `challenge-attempts-rls-smoke.mjs` constant.
- Procedure: navigate to `/login`, fill `#email` + `#password`, click Submit, assert URL redirect to `/app` or `/coach`.

### Phase 4J - Authenticated browser Just Lift smoke

**Athlete proof:**
- Login as `athlete-smoke@vanta.test` → redirected to `/app` (athlete dashboard).
- `/app` loaded: "Home | Vanta", athlete nav shows **Just Lift** link, "Open Just Lift" button present.
- `/app/trials` loaded: title "Just Lift | Vanta" — enabled experience, NOT off-state.
- 5 challenge cards rendered: Tempo Squat, Push-Up Rhythm, Lunge Control, Jump Timing, Deadlift Tempo.
- Attempt scoring panel with "Score attempt" / disabled "Save attempt".
- "No Just Lift result yet" / "No saved Just Lift attempts yet" → honest empty states.
- No private video URL exposed in accessibility tree.

**Coach proof:**
- Login as `coach-smoke@vanta.test` → redirected to `/coach` (coach dashboard).
- `/coach` loaded: "Dashboard | Vanta", "Smoke Team A" team context, review queue for Athlete Smoke.
- `/coach/athletes` loaded: Athlete Smoke (assigned) visible; Athlete Unrelated Smoke NOT visible.
- Athlete detail (`/coach/athletes/df8486d1-...`) loaded: "Just Lift insights (read-only)" section present.
- Tempo Squat attempt shown: "Latest May 2, 11:04 AM · confidence 84%".
- No edit controls in Just Lift section (read-only confirmed by label and absence of write buttons).
- No private video URL exposed in accessibility tree.

### Phase 4K - Final verification command run

- `npm test` -> PASS (`473/473`)
- `npm run type-check` -> PASS
- `npm run smoke:staging` -> PASS WITH STAGED ITEMS (`4 PASS / 5 WARN / 0 FAIL`)

### Current consolidated decision

- Just Lift browser smoke: **PASS**.
- Just Lift staging-ready: **YES** — authenticated athlete + coach browser smoke passes with all required evidence.
- Closed-beta core remains `ready` in compatibility smoke output with staged warnings.
- Stripe remains deferred.

---

## Phase 4 — Final Build Gate (2026-05-02)

### npm run build result

- Date/time: `2026-05-02 12:01 -07:00`
- Branch: `chore/source-control-stabilization` @ `8521a08`
- Command: `npm run build`
- Exit code: **0 — PASS**
- Compiled in: 26.4 s
- Static pages generated: 38/38
- Route count: 44 routes
- Non-blocking warnings (test files only):
  - `src/tests/api-events.test.ts:190` — `_ts` assigned but never used (`@typescript-eslint/no-unused-vars`)
  - `src/tests/upload-flow.test.ts:126` — `mockedCreateRepCapture` assigned but never used (`@typescript-eslint/no-unused-vars`)
  - No warnings in production source files.

### Phase 4 acceptance complete

- [x] `npm run build` — **PASS** (exit 0, 38/38 static pages)
- [x] `npm run type-check` — PASS (recorded Phase 4K)
- [x] `npm test` — PASS (473/473, recorded Phase 4K)
- [x] `npm run smoke:staging` — PASS WITH STAGED ITEMS (4 PASS / 5 WARN / 0 FAIL, recorded Phase 4K)
- [x] Just Lift browser smoke — PASS (athlete + coach, recorded Phase 4J)

---

## Phase 5 — Beta Cohort Prep

| Document | Status |
|----------|--------|
| `docs/BETA_COHORT_RUNBOOK.md` | CREATED |
| `docs/BETA_FEEDBACK_FORM.md` | CREATED |
| `docs/BETA_MONITORING_CHECKLIST.md` | CREATED |
| `docs/BETA_BUG_REPORT_TEMPLATE.md` | CREATED |
| `docs/BETA_ROLLBACK_PLAN.md` | CREATED |

### Phase 5 scope

- Cohort: 3–5 athletes, 1 coach, 1 week
- Focus flows: login, upload, analysis result, coach review, Just Lift, replay, report/export
- Collection: bugs and confusion points
- Monitoring: auth/upload/storage/RLS/readiness logs
- Payment posture: no payment friction; Stripe deferred

---

## Phase 6A/6B — Music + Adjustable Metronome (2026-05-02)

| Area | Status | Notes |
|------|--------|-------|
| Music Bank architecture plan | COMPLETE | `docs/JUST_LIFT_MUSIC_BANK_PLAN.md` |
| Metronome domain helpers | COMPLETE | `src/lib/game/metronome.ts` |
| Metronome UI component | COMPLETE | `src/components/athlete/metronome-mode.tsx` |
| Metronome route | COMPLETE | `src/app/app/metronome/page.tsx` |
| Just Lift navigation link | COMPLETE | Added "Modes" section in `demo-screens.tsx` |
| `metronome-free` template registration | COMPLETE | Added to `challenge-templates.ts`; fixes server-side save blocker |
| BPM range alignment | COMPLETE | `rhythm-scoring.ts` now clamps to 20–240; all enforcement points consistent |
| Metronome persistence (end-to-end) | COMPLETE | `submitChallengeAttemptAction` accepts `metronome-free`; `rawOutput.metronomeSettings` preserved |
| Metronome leaderboard/replay | COMPLETE | Personal leaderboard, replay breakdown, coach read path all work for `metronome-free` attempts |
| Metronome tests | COMPLETE | 47 tests in `metronome.test.ts` + 7 in `challenge-templates.test.ts` + leaderboard/replay coverage |
| `npm test` | PASS | 526/526 |
| `npm run type-check` | PASS | Zero errors |
| `npm run build` | PASS | Exit 0 |
| SoundCloud integration | DEFERRED (staging priority vs Spotify) | Phase 6F code dormant until `SOUNDCLOUD_*` |
| Spotify Music Bank import | **LIVE `vanta-beta` (`2c4884b`)** | Phase 6F.3; **`SPOTIFY_*`** server-only; **`limit≤10`** on **`GET /search`**; see ENVIRONMENT §1.5c · **`docs/STAGING_SMOKE_RESULTS.md`**
| Uploaded MP3 storage | STAGING DB + smoke PASS | Migration `20260504000000` applied; `music-upload:smoke` PASS; browser upload on deployed URL pending redeploy alignment |
| Music Bank schema (`music_tracks`) | COMPLETE | Migrations `20260503120000` (+ `20260505120000` **`provider=spotify`**); **staging-verified Phase 6C.2**; legacy `music_bank_tracks` retained |
| Copyright-free music bank | DEFERRED | Phase 6E roadmap |
| Stripe/billing | DEFERRED | Unchanged |

### Phase 6A — Architecture documentation
- Created `docs/JUST_LIFT_MUSIC_BANK_PLAN.md` with:
  - Current Just Lift state
  - Three mode types: Metronome Mode, Song Sync Mode, Challenge Mode
  - Adjustable Metronome MVP spec
  - Music Bank data model (7 source types: manual, soundcloud, spotify, uploaded_mp3, royalty_free, ai_generated, app_preset)
  - Rights and safety model (private by default; license metadata required; no ripping; no false copyright claims)
  - BPM sync maturity model (manual → track metadata → BPM detection)
  - Phased roadmap 6B–6G
  - Future env var placeholders (`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI`, `SOUNDCLOUD_CLIENT_ID`, `SOUNDCLOUD_CLIENT_SECRET`, `SOUNDCLOUD_REDIRECT_URI`) — do not commit secrets
  - Spotify + SoundCloud API constraints and hard guardrails (metadata/embed-first; no preview persistence)

### Phase 6B — Adjustable Metronome Mode
- New files:
  - `src/lib/game/metronome.ts` — domain helpers
  - `src/components/athlete/metronome-mode.tsx` — athlete UI
  - `src/app/app/metronome/page.tsx` — route
  - `src/tests/metronome.test.ts` — unit tests
- Modified files:
  - `src/components/athlete/demo-screens.tsx` — "Modes" nav link, no challenge flow change
  - `src/lib/game/challenge-templates.ts` — `metronome-free` template registered (Phase 6B fix)
  - `src/lib/game/rhythm-scoring.ts` — BPM 20–240 clamp added to `computeRhythmScore` (Phase 6B fix)
- Guardrails verified:
  - No Stripe code touched
  - No new public/global leaderboard
  - No new Supabase policies or migrations
  - No private video URL exposure
  - Auth middleware unchanged
  - Spotify/SoundCloud live API **optional** per owner-supplied keys; Stripe not integrated
  - RLS unchanged

### Phase 6B save-path fix
- **Blocker:** `metronome-free` slug was absent from `CHALLENGE_TEMPLATES`; `submitChallengeAttemptAction` rejected it with `"Challenge template is unavailable."`.
- **Fix:** `metronome-free` registered as active template (`exerciseType: custom_other`, `targetBpm: 60`, `scoringMode: rhythm`, `difficulty: beginner`).
- **BPM range decision:** canonical product range is **20–240 BPM** (fallback 60 for invalid input). Enforced consistently in `metronome.ts`, `challenge-attempts.ts`, UI slider/input, and now `rhythm-scoring.ts`.
- **End-to-end path:** `metronome-mode.tsx` → `submitChallengeAttemptAction` → `normalizeChallengeAttempt` → `createChallengeAttempt` → `challenge_attempts`. `rawOutput.metronomeSettings` preserved. Personal leaderboard, replay breakdown, and coach assigned read path all work without slug-specific changes or RLS modifications.

### Phase 6C — Tests and Verification
- Test categories in `src/tests/metronome.test.ts` (47 tests):
  - Invalid BPM clamping and fallback
  - Beat interval math (all subdivisions)
  - Target rep duration computation
  - Score timing against beat grid (cross-module with `computeRhythmScore`)
  - Custom metronome challenge attempt normalization (slug, type, BPM range, null scores, rawOutput)
  - Scoring BPM range enforcement (clamp at 20 and 240, fallback for invalid)
- `src/tests/challenge-templates.test.ts` (7 tests): 6-template count, `metronome-free` registration and server-validator pattern.
- `src/tests/personal-leaderboard.test.ts` (6 tests): metronome-free grouping, best score, replay, mixed-challenge leaderboard.
- `src/tests/replay-breakdown.test.ts` (4 tests): metronome-free replay with `metronomeSettings` in rawOutput.
- Results: **526/526 PASS** (full suite), **type-check PASS**, **build PASS**

### Phase 6C — Documentation updates (Phase 6A–6B era)
- `docs/JUST_LIFT_MUSIC_BANK_PLAN.md` — created (Phase 6A); Phase 6B fix noted
- `docs/MVP5_IMPLEMENTATION.md` — Phase 6A/6B/6C addendum + Phase 6B fix appended
- `docs/MVP5_GAMIFIED_LAYER_AUDIT.md` — Phase baseline addenda
- `docs/MASTER_EXECUTION_PLAN.md` — Phase 6 section updated (this section)

## Phase 6C.2 — Manual Music Bank staging verification (2026-05-03)

- Source: branch `chore/source-control-stabilization`, commit `a9e2344` (deployed via `vercel deploy --prod --yes`).
- Staging DB: linked `supabase db push` applied `20260502130000_music_bank_tracks.sql` + `20260503120000_music_tracks.sql` (**non-destructive** toward legacy catalog).
- RLS/automation: `npm run music-tracks:rls-smoke` → **PASS** (`scripts/music-tracks-rls-smoke.mjs`).
- Browser: athlete **`/app/metronome`** — Music Bank CRUD + BPM sync + metronome save flow **PASS** (see `docs/STAGING_SMOKE_RESULTS.md`).
- Repo gates: **540** unit tests PASS; `npm run build` PASS; `npm run type-check` PASS; `npm run smoke:staging` PASS WITH STAGED ITEMS (billing disabled; readiness `degraded` for missing Stripe — unchanged).
- **Next (post–6D.3):** Redeploy `vanta-beta` from repo head so Music Bank **Upload MP3** ships to the live URL; rerun athlete browser checklist. SoundCloud, Stripe checkout enablement remain **deferred**.

## Phase 6D — Uploaded MP3 private storage (2026-05-03, code + local gates)

- **Migration:** `supabase/migrations/20260504000000_music_tracks_storage_bucket.sql` — `music-tracks` bucket (private, 20 MB, audio/mpeg + audio/mp3), Storage RLS owner-only (`storage_path_athlete_id(name) = auth.uid()`).
- **Application:** reuse `public.music_tracks`; uploads: `provider=uploaded_mp3`, `playback_type=upload`, `storage_path=<path>`, `rights_status=user_provided`, `visibility=private`; `uploadMp3MusicTrackAction` + `getMusicTrackSignedPlaybackUrlAction` (60s signed URL, not persisted); delete removes Storage object when applicable.
- **Validation:** `uploaded-track-validation.ts`; extended `music-track-validation.ts` for uploaded rows.
- **Tests:** `npm test` → **554** PASS; `npm run type-check` / `npm run build` PASS.
- **Smoke:** `npm run music-upload:smoke` (`scripts/music-upload-smoke.mjs`) — **PASS** on staging after **`supabase db push`** (Phase 6D.3).
- **Limitations:** no BPM detection, no waveform, catalog live APIs require owner **`SPOTIFY_*`** (priority) or **`SOUNDCLOUD_*`**, no AI music, no copyright-free attestations, Stripe still deferred.

### Phase 6E — Stop Before APIs (remaining deferred scopes)
- Spotify: **Vercel `SPOTIFY_*` configured**; **`20260505120000`** applied; **`ca86bb9`** **`SPOTIFY_MARKET`** normalization + **`2c4884b`** search **`limit`** cap (**400 Invalid limit** when **`limit=15`**); **`vanta-beta`** browser search/import verified (**`docs/STAGING_SMOKE_RESULTS.md`**, **`docs/deployment/ENVIRONMENT.md`** §1.5c)
- SoundCloud: **code retained**; staging **`SOUNDCLOUD_*`** deferred vs Spotify
- Uploaded MP3: **Phase 6D staging DB + automated smoke complete** — browser upload on **`vanta-beta`** pending deploy alignment with repo
- Music Bank **`music_tracks`**: staging-shipped; **Spotify** UI first + **SoundCloud** optional when configured
- AI-generated royalty-free catalog automation: **deferred**
- All deferred API phases above require explicit owner approval before widening scope beyond manual Music Bank MVP.

*This document is updated in-place as each phase completes.*
