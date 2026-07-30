# Vanta Production Baseline Audit

> **HISTORICAL (2026-07-30):** This audit’s working-tree **NO-GO** was superseded by release candidate `release/vanta-v1` @ `5131dd4` after repo-gate fixes and live verification. Current authority: [`VANTA_V1_RELEASE_REPORT.md`](VANTA_V1_RELEASE_REPORT.md).

> **Audit date:** 2026-07-30 (document id retained as `2026-07-29` per release request)  
> **Auditor role:** Staff engineer / release auditor  
> **Repository:** Rexfordd2/Vanta  
> **Branch:** `audit/vanta-production-baseline`  
> **Baseline HEAD (pre-audit-doc commit):** `5cd38f3f943e83b537d46fb57b2ab89b5a72c469`  
> **Scope:** Read-only inventory + local §1 verification. **No application code changes.**

---

## Current release verdict

### **NO-GO** (historical — superseded)

Closed-beta / production release is **NO-GO** on this working tree.

| Gate | Result |
|------|--------|
| SHIP_CHECKLIST §1 (repo) via `npm run preflight:repo` | **FAIL** → `RESULT: NO-GO` |
| Deploy gate (`preflight:closed-beta`) | **BLOCKED** — not run (`LAUNCH_BASE_URL` unset; ops/env not verified this audit) |
| Live athlete upload / coach review on deployed URL | **BLOCKED** — requires human dashboard + live URL |
| Dirty tree + failing unit tests | **FAIL** — see § Command results |

**Next authorized phase:** Fix §1 unit-test failures (signup error mapping) and stabilize/commit or discard dirty-tree WIP, then re-run `npm run preflight:repo` to restore `RESULT: REPO_GO`. Do **not** proceed to deploy/preflight:closed-beta until §1 is green on a clean tree.

---

## 1. Repository / release state

**Status: PASS** (inventory complete; dirty tree documented)

| Item | Value |
|------|--------|
| Current branch | `audit/vanta-production-baseline` (created from `release/video-bpm-final-pass`) |
| HEAD SHA (code baseline) | `5cd38f3f943e83b537d46fb57b2ab89b5a72c469` — `fix: prevent live capture crash when pose detection fails` |
| Tags | **None** (`git tag -l` empty) |
| Remote | `https://github.com/Rexfordd2/Vanta.git` |
| Ahead of `main` | 19 commits (`git rev-list --left-right --count main...HEAD` → `0 19`) |
| Stashes | 2 present (not applied this audit) |

### Open / notable branches

| Branch | Notes |
|--------|--------|
| `main` | `21d5edf` — Stripe webhook mock fix; README still upload-only narrative |
| `release/closed-beta` | Local only (`c7b18c5` Initial commit - Vanta closed beta candidate) |
| `release/video-bpm-final-pass` | Upstream of this audit; tracks `origin/release/video-bpm-final-pass` |
| `remotes/origin/main` | Present |
| `remotes/origin/release/video-bpm-final-pass` | Present |
| `chore/source-control-stabilization`, `safety/*` | Local safety/chore branches |

### Uncommitted / untracked at audit time (not committed)

**Modified**

- `docs/BETA_ROLLBACK_PLAN.md`
- `src/app/(auth)/signup/page.tsx`
- `src/lib/spotify/spotify-client.ts`
- `src/tests/spotify-client.test.ts`
- `src/tests/spotify-server-actions.test.ts`

**Untracked (selected)**

- `docs/CODEX_*.md`, `docs/deployment/*`
- `e2e/preview-smoke.spec.ts`
- Capture/Spotify QA scripts under `scripts/`
- `src/tests/signup-action.test.ts` ← drives 4 test failures
- `src/tests/spotify-bpm-local-flow.test.ts`
- `supabase/config.toml`

### Deployment configuration

| Item | Finding |
|------|---------|
| Host | Vercel (docs + CI narrative); **no `vercel.json` in repo** |
| CI | `.github/workflows/ci.yml` — Node **20**, `npm ci` → type-check → test → lint → build; triggers on `main` push/PR only |
| Package manager | **npm** (`package-lock.json` present; README still says `npm install`) |
| Node expectation | CI pins **20**; local audit ran **v22.11.0** / npm **10.9.0**; no `.nvmrc` / `engines` field in `package.json` |
| Canonical beta host (docs) | `https://vanta-beta.vercel.app` referenced in rollback/canonical-origin tests — **not verified live this audit** |

---

## 2. Framework / toolchain

**Status: PASS**

| Layer | Value |
|-------|--------|
| Framework | Next.js **15.5.15** (App Router) |
| Language | TypeScript **5** (strict via `tsc --noEmit`) |
| UI | React **19**, Tailwind CSS **3.4** |
| Auth/DB/Storage | Supabase (`@supabase/ssr` 0.10.2, `@supabase/supabase-js` 2.103.0) |
| CV (client) | `@mediapipe/tasks-vision` **0.10.21** |
| Billing | Stripe **22** |
| Tests | Vitest **3.1** + Testing Library; Playwright present for e2e |
| Charts | Recharts |

### Build / verify commands (from `package.json`)

| Script | Command |
|--------|---------|
| Dev | `npm run dev` |
| Build | `npm run build` |
| Type-check | `npm run type-check` / `typecheck` → `tsc --noEmit` |
| Unit tests | `npm run test` → `vitest run` |
| Lint | `npm run lint` → `next lint` |
| Repo preflight | `npm run preflight:repo` |
| Closed-beta preflight | `npm run preflight:closed-beta` (needs `LAUNCH_BASE_URL`) |
| Full ship | `npm run preflight:ship` |

---

## 3. Route inventory

**Status: PASS** (complete from `src/app/**/page.tsx` + `route.ts` + `next build` route table)

### Public / marketing

| Path | Notes |
|------|--------|
| `/` | Landing |
| `/beta` | Beta offer + checkout CTA |
| `/privacy`, `/terms` | Legal |
| `/sample-breakdown` | Marketing sample |
| `/checkout/success`, `/checkout/cancel` | Stripe return URLs |
| `/login`, `/signup`, `/forgot-password` | Auth |
| `/login/reset-password` | Post-reset password update |
| `/invite`, `/invite/complete` | Invite acceptance |
| `/auth/callback` | Supabase PKCE/OTP exchange |

### Athlete (`/app/*` — JWT role `athlete`)

| Path | Notes |
|------|--------|
| `/app` | Home |
| `/app/grade` | Primary capture hub (live record + upload) |
| `/app/capture` | **Redirects** → `/app/grade` |
| `/app/processing/[repId]`, `/app/result/[repId]`, `/app/result/[repId]/breakdown` | Analysis loop |
| `/app/compare/[repId]`, `/app/session/[sessionId]`, `/app/progress` | Progress |
| `/app/settings`, `/app/audio-test` | Settings / audio probe |
| `/app/trials` | Redirects to Just Lift when `gameMode`; else `/app` |
| `/app/metronome` | Gated by `FLAGS.gameMode` |
| `/app/game-modes`, `/app/game-modes/[modeId]`, `.../[challengeId]`, `attempt`, `result` | Training games |
| `/app/game-modes/just-lift`, `athletic-trials`, `apocalyptic-training` | Mode entry points |

### Coach (`/coach/*` — JWT role `coach`)

| Path | Notes |
|------|--------|
| `/coach` | Dashboard |
| `/coach/athletes`, `/coach/athletes/[athleteId]` | Roster |
| `/coach/review`, `/coach/review/[repId]` | Review queue + detail (includes video URL action) |
| `/coach/insights`, `/coach/settings` | Insights / settings |

### Admin / internal (`/internal/*` — JWT role `admin`)

| Path | Notes |
|------|--------|
| `/internal/dashboard` | KPI dashboard |
| `/internal/readiness` | HTML readiness panel |

### Demo

| Path | Notes |
|------|--------|
| `/demo` | Investor showcase; **only when** `NEXT_PUBLIC_DEMO_MODE=true`; else middleware → `/` |

### API

| Method / Path | Gate |
|---------------|------|
| `GET /api/health` | Open |
| `GET /api/launch/status` | Open (safe deployment snapshot) |
| `GET /api/internal/readiness` | Bearer when `INTERNAL_READINESS_SECRET` set |
| `POST /api/internal/rep-video-pipeline` | Bearer / `INTERNAL_REP_VIDEO_PIPELINE_SECRET` |
| `GET /api/internal/spotify-probe` | Readiness-secret gated |
| `POST /api/analyze` | Bearer |
| `POST /api/events` | Open (+ rate limit); needs service role |
| `POST /api/billing/checkout` | Public; session optional for `client_reference_id` |
| `POST /api/webhooks/stripe` | Stripe-signed |
| `POST /api/invite` | Coach session |

---

## 4. Feature flags and defaults

**Status: PASS**  
Source: `src/config/feature-flags.ts`

| Flag | Env override | Default |
|------|--------------|---------|
| `demoMode` | `NEXT_PUBLIC_DEMO_MODE` | **`false`** |
| `manualReviewFallback` | `NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK` | **`true`** |
| `billingEnabled` | `NEXT_PUBLIC_BILLING_ENABLED` | **`false`** |
| `gameMode` | `NEXT_PUBLIC_ENABLE_GAME_MODE` | **`false`** |
| `clientPoseExtraction` | `NEXT_PUBLIC_CLIENT_POSE` | **`true`** |
| `SERVER_FLAGS.enableDebugLogging` | `ENABLE_DEBUG_LOGGING` | **`false`** |
| `SERVER_FLAGS.skipAnalysisCache` | `SKIP_ANALYSIS_CACHE` | **`false`** |

**Doc gap:** Product constitution lists only 3 flags (`DEMO_MODE`, `MANUAL_REVIEW_FALLBACK`, `BILLING_ENABLED`). Code also has `gameMode` + `clientPoseExtraction`. `.env.local.example` omits `NEXT_PUBLIC_ENABLE_GAME_MODE` and `NEXT_PUBLIC_CLIENT_POSE`.

---

## 5. Environment variables

**Status: PASS** (inventory; live values **not** audited — no secrets)

### Required for non-demo production runtime

| Variable | Role |
|----------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client auth/RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | Server writes / invites / events / webhooks |
| `NEXT_PUBLIC_APP_URL` | Auth email / invite / checkout return origin |
| `NEXT_PUBLIC_DEMO_MODE` | Must be literal **`false`** for closed-beta preflight |

### Optional / feature-gated (non-exhaustive; see also untracked `docs/deployment/DEPLOYMENT_ENV_CHECKLIST.md`)

| Group | Variables |
|-------|-----------|
| Feature flags | `NEXT_PUBLIC_BILLING_ENABLED`, `NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK`, `NEXT_PUBLIC_ENABLE_GAME_MODE`, `NEXT_PUBLIC_CLIENT_POSE` |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_PRICE_FOUNDING_COACH_MONTHLY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` |
| Analytics | `NEXT_PUBLIC_ANALYTICS_ENDPOINT` |
| Readiness / pipeline | `INTERNAL_READINESS_SECRET`, `INTERNAL_REP_VIDEO_PIPELINE_SECRET` |
| Spotify | `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, (+ optional redirect/API/market) |
| SoundCloud | `SOUNDCLOUD_CLIENT_ID`, `SOUNDCLOUD_CLIENT_SECRET`, (+ optional) |
| Buckets | `SUPABASE_REP_VIDEOS_BUCKET`, `SUPABASE_REP_THUMBNAILS_BUCKET`, `SUPABASE_MUSIC_TRACKS_BUCKET` |
| Pose CDN | `NEXT_PUBLIC_MEDIAPIPE_WASM_BASE` |
| Debug | `NEXT_PUBLIC_CAPTURE_DEBUG`, `NEXT_PUBLIC_CAPTURE_AUDIO_DEBUG`, `ENABLE_DEBUG_LOGGING`, `SKIP_ANALYSIS_CACHE` |
| Tooling shell | `LAUNCH_BASE_URL`, `LAUNCH_VERIFY_ROLE_*`, `DEMO_SEED_PASSWORD`, `STAGING_BASE_URL` |

**`.env.local.example` is incomplete** relative to code (missing Spotify/SoundCloud/game mode/client pose/pipeline secret). Prefer the deployment checklist for full inventory.

---

## 6. Supabase schema / migrations / remote deps

**Status: BLOCKED** (repo inventory **PASS**; remote apply status **unknown** without dashboard)

### Migrations in repo (18 files; ordered)

| File | Purpose (summary) |
|------|-------------------|
| `20260406120000_vanta_initial_schema.sql` | Core tables, RLS, functions, triggers, `rep-videos` + `rep-thumbnails` buckets |
| `20260407130000_analytics_events.sql` | `analytics_events` |
| `20260407150000_storage_delete_policies.sql` | Storage DELETE policies |
| `20260414000000_write_policies_and_camera_angles.sql` | Analysis write policies + camera angles |
| `20260427223000_coach_comments.sql` | `coach_comments` |
| `20260429181000_challenge_attempts.sql` | `challenge_attempts` (v1) |
| `20260502130000_music_bank_tracks.sql` | `music_bank_tracks` |
| `20260503120000_music_tracks.sql` | `music_tracks` |
| `20260504000000_music_tracks_storage_bucket.sql` | `music-tracks` bucket + policies |
| `20260505120000_music_tracks_provider_spotify.sql` | Spotify provider columns |
| `20260511120000_rep_captures_upload_error.sql` | Upload error column |
| `20260511180000_rep_pipeline_status_pose_rls.sql` | Pipeline statuses + pose_frames write RLS |
| `20260511190503_video_rls_storage_hardening.sql` | **EMPTY FILE** in repo |
| `20260512200000_analysis_status_graded.sql` | `graded` / `grading_failed` enum values |
| `20260513120000_spotify_track_bpm_cache.sql` | `spotify_track_bpm_cache` |
| `20260513130000_rep_video_rls_storage_hardening.sql` | Hardened storage path validators + policies |
| `20260601173000_training_games_beta_schema.sql` | Training games / `challenge_attempts` evolution |
| `20260623120000_capture_manifest.sql` | `capture_manifest`, quality/tag, game linkage |

### Core public tables (from migrations)

`profiles`, `coach_profiles`, `athlete_profiles`, `teams`, `team_coaches`, `team_athletes`, `movement_profiles`, `scoring_models`, `fault_definitions`, `cue_definitions`, `missions`, `sessions`, `rep_captures`, `pose_frames`, `rep_analyses`, `metric_scores`, `detected_faults`, `recommended_cues`, `session_scores`, `trend_scores`, `achievements`, `coach_reviews`, `beta_leads`, `billing_customers`, `analytics_events`, `coach_comments`, `challenge_attempts`, `music_bank_tracks`, `music_tracks`, `spotify_track_bpm_cache`

### Storage buckets

| Bucket | Source |
|--------|--------|
| `rep-videos` | Initial schema |
| `rep-thumbnails` | Initial schema |
| `music-tracks` | `20260504000000_music_tracks_storage_bucket.sql` |

### Functions / triggers (high level)

- `set_updated_at` + per-table update triggers  
- Storage path helpers: `storage_path_athlete_id`, later `is_uuid_path_segment`, `storage_rep_videos_path_valid`, `storage_rep_thumbnails_path_valid`  
- Role/team helpers: `current_user_role`, `is_team_coach`, `is_team_athlete`, `is_assigned_athlete`, `is_shared_team_coach`  
- Extensive RLS policies on all app tables + storage objects  

### Expected remote / external dependencies

| Dependency | Purpose |
|------------|---------|
| Supabase Auth + Postgres + Storage | Core |
| Supabase Auth email / SMTP | Invite + password reset delivery |
| Stripe API + webhook endpoint | Billing |
| Spotify Web API | Music Bank / BPM (optional) |
| SoundCloud API | Music Bank import (optional) |
| MediaPipe WASM CDN (`cdn.jsdelivr.net` / Google storage model) | Client pose |
| Vercel | Hosting |

**Contradiction:** README / SHIP_CHECKLIST / LAUNCH_CHECKLIST still say “apply **three** migrations.” Code requires **many more** for video pipeline, music, games, capture manifest.

---

## 7. Feature implementation status

| Feature | Status | Evidence |
|---------|--------|----------|
| Uploaded video | **Implemented (code)** / **Ops BLOCKED** | Three-phase upload in `GradeClipScreen` + `upload-client`; Storage buckets in migrations |
| In-browser camera recording | **Implemented** | `/app/grade` + `LiveCapturePanel`; README claims otherwise |
| MediaRecorder | **Implemented** | `src/lib/capture/media-recorder.ts` |
| MediaPipe / pose extraction | **Implemented (client)** | `@mediapipe/tasks-vision`, `pose-landmarker-client.ts`, `extract-client-pose-frames.ts`; flag `clientPoseExtraction` default true |
| LandmarkFrame generation | **Implemented** | Client extract + DB `pose_frames` + sidecar path in rep-video pipeline |
| Automated scoring | **Implemented (hybrid rule engine)** | `productionHybridAdapter` + landmark extractor; no server-side deep CV model |
| Manual review fallback | **Implemented** | `manualReviewFallback` adapter + confidence routing; flag default true |
| Coach override | **Implemented** | `submitCoachReviewAction`, `overrideRepReview`, coach review UI |
| Coach video playback | **Implemented (code)** | `getRepVideoUrlAction` used in `coach-screens.tsx` — contradicts older BLOCKERS “stubbed video review” claim |
| Vanta Trials | **Implemented (gated)** | Missions/trials modules; `/app/trials` redirects into game modes when `gameMode` |
| Just Lift | **Implemented (gated)** | `/app/game-modes/just-lift`; requires `NEXT_PUBLIC_ENABLE_GAME_MODE=true` |
| Metronome | **Implemented (gated)** | `/app/metronome` + capture metronome during live record |
| Music Bank | **Implemented (schema + lib)** | `music_tracks` / `music_bank_tracks` + storage bucket |
| Spotify | **Implemented (optional env)** | Client/actions/smoke scripts; needs `SPOTIFY_CLIENT_*` |
| SoundCloud | **Implemented (optional env)** | Client/config; needs `SOUNDCLOUD_CLIENT_*` |
| Billing | **Code complete / Ops optional** | Checkout + webhook; needs Stripe env + dashboard webhook |
| Analytics | **Code complete / Ops optional** | `/api/events` + client queue; needs endpoint + migration + service role |
| Invitations | **Implemented** | `POST /api/invite` + `/invite` accept flow |
| Password reset | **Implemented** | `/forgot-password` → email → `/login/reset-password` |
| Email delivery | **BLOCKED (ops)** | Depends on Supabase Auth SMTP/provider; no in-repo delivery audit |

---

## 8. Contradictions (docs vs docs vs code)

**Status: FAIL** (multiple material contradictions)

| # | Conflict | Detail |
|---|----------|--------|
| C1 | README vs code — camera | README: “In-browser camera recording is **not** part of the current beta UI.” Code: live record is first-class on `/app/grade`. |
| C2 | README / SHIP / LAUNCH vs migrations | Docs list **3** migrations; repo has **18** (plus empty hardening stub). |
| C3 | Product constitution architecture vs tree | Constitution shows `(athlete)/(coach)/trials` layout; actual App Router uses `app/`, `coach/`, `app/game-modes/*`. |
| C4 | Constitution flags vs code | Missing `gameMode`, `clientPoseExtraction` in constitution §11. |
| C5 | Auth roles doc vs code | `docs/auth-roles-onboarding.md` says gates use **only** `user_metadata.role`. Code (`session-role.ts`) prefers **`app_metadata.role`**, then `user_metadata.role`. Live-beta doc sometimes cites `app_metadata`. |
| C6 | BLOCKERS B-01 / investor concerns vs code | BLOCKERS still frames “no video review” / upload ops as primary gaps; code now has signed video URL for coaches + live capture + client pose. B-02/B-06 text partly stale. |
| C7 | BLOCKERS B-06 vs pipeline | Claims analysis is “synchronous mock”; code has `rep-video-pipeline`, graded statuses, internal worker route. |
| C8 | LAUNCH_CHECKLIST test counts | Claims ~344 tests / 21 files; current run **882** tests / **85** files. |
| C9 | LAUNCH_CHECKLIST “No `supabase/config.toml`” | Untracked `supabase/config.toml` now exists in working tree. |
| C10 | `.env.local.example` vs code | Omits Spotify, SoundCloud, game mode, client pose, pipeline secret, MediaPipe WASM override. |
| C11 | Product constitution “Coaches record athlete reps” vs README upload-first | Mixed product story: constitution coach-record vs README athlete-upload vs code athlete live/upload. |

---

## 9. Live-capture history (removed / disabled / restored)

**Status: PASS** (history searched; **nothing restored this phase**)

### Key commits / files

| SHA | Message | Relevance |
|-----|---------|-----------|
| `0fb6fea` | fix: repair clip grading flow and simplify Just Lift UX | **Added** `src/lib/capture/media-recorder.ts`; live capture panel inlined in `grade-clip-screen.tsx`; `/app/grade` hub; `/app/capture` → `/app/grade` |
| `c0fbd88` | fix: make capture fullscreen and audible on mobile | **Extracted** `src/components/athlete/live-capture-panel.tsx` (inline panel removed from grade screen, not deleted as product capability) |
| `415b113` | fix: restore rhythm live capture and simplify grade tab | **Restored/expanded** rhythm + metronome wiring around live capture (`capture-rhythm-panel.tsx`, `capture-metronome.ts`) |
| `5cd38f3` | fix: prevent live capture crash when pose detection fails | Crash containment for pose overlay / live panel (`capture-crash-containment.test.ts`) |
| `142f53e` | feat: ship video grading, rep pipeline, and Spotify BPM integration | Client pose extract + grading pipeline |
| `54706e9` / `012026f` | capture manifest / game tags | Manifest persistence for live/upload |

### Findings

- No `git` evidence of permanent **deletion** of `live-capture-panel.tsx` or `media-recorder.ts` from the tree after introduction.  
- “Restore rhythm live capture” indicates a **feature regression/repair** of rhythm UX, not a full removal of MediaRecorder.  
- README line denying camera recording predates/conflicts with this line of commits and remains unupdated on `main` and current HEAD.  
- **Do not restore anything yet** — live capture is already present on HEAD.

---

## 10. Demo data vs production paths

**Status: PASS** (with ops caveats)

| Path | Can enter real production data? |
|------|----------------------------------|
| `/demo` hardcoded showcase (`DEMO_ATHLETE`, etc.) | **No** when `NEXT_PUBLIC_DEMO_MODE≠true` (middleware redirects to `/`). In demo mode, UI-only; does not write Supabase. |
| Athlete/coach localStorage demo state (`vanta.demo.athlete-session.v1`) | **Only when** `FLAGS.demoMode===true`. Production mode uses server actions → Supabase. |
| `scripts/seed-demo.mjs` | **Yes, if operator points it at a prod Supabase URL** — human ops risk, not automatic. |
| Analytics localStorage queue | Flushes to `/api/events` when endpoint configured — real events, not demo seed rows. |
| Misconfig `NEXT_PUBLIC_DEMO_MODE=true` on a real-user host | **Auth bypass** — stop-ship; demo UI state still localStorage-first, but product is unsafe. |

**Verdict:** With `NEXT_PUBLIC_DEMO_MODE=false`, demo seed/showcase data does **not** automatically enter production DB paths. Residual risks are operator seed scripts and accidental demo-mode deploy.

---

## Command results (exact)

Audit machine: Windows, Node `v22.11.0`, npm `10.9.0`, cwd `C:\Users\13109\Desktop\Vanta`.

### `npm ci`

| Field | Value |
|-------|--------|
| Exit | **0** |
| Notes | `EBADENGINE` warning: `eslint-visitor-keys@5.0.1` wants Node `^20.19.0 \|\| ^22.13.0 \|\| >=24`; local `22.11.0` below that band. Deprecated `whatwg-encoding` advisory only. |

### `npm run type-check`

| Field | Value |
|-------|--------|
| Exit | **0** |
| Result | **PASS** |

### `npm run test`

| Field | Value |
|-------|--------|
| Exit | **1** |
| Summary | Test Files **1 failed** \| **83 passed** (85); Tests **4 failed** \| **878 passed** (882); **1** unhandled Vitest error (`ERR_REQUIRE_ESM` from `@csstools/css-calc` via jsdom stack) |
| Result | **FAIL** |

#### Failing test names

1. `src/tests/signup-action.test.ts` › `signupAction` › maps auth email send throttling to email-rate-limit  
2. `src/tests/signup-action.test.ts` › `signupAction` › maps throttling message to email-rate-limit when code is missing  
3. `src/tests/signup-action.test.ts` › `signupAction` › maps invalid email from Supabase to invalid-email  
4. `src/tests/signup-action.test.ts` › `signupAction` › rolls back created auth user when profile bootstrap fails  

**Notes:** `signup-action.test.ts` is **untracked WIP**. UI in dirty `signup/page.tsx` already handles `email-rate-limit` / `invalid-email` / `profile-setup-failed`, but `signupAction` in `src/app/(auth)/actions.ts` still redirects many Auth failures to generic `signup-failed`. Failures were **not** suppressed.

### `npm run lint`

| Field | Value |
|-------|--------|
| Exit | **0** |
| Result | **PASS** (warnings only: unused vars in several lib/test files; `next lint` deprecation notice for Next 16) |

### `npm run build`

| Field | Value |
|-------|--------|
| Exit | **0** |
| Result | **PASS** |
| Output | Next.js 15.5.15; compiled; **46/46** static pages generated; middleware **89 kB**; loaded `.env.local` (presence only — secrets not recorded) |

### `npm run preflight:repo`

| Field | Value |
|-------|--------|
| Exit | **1** |
| Roll-up | `3 PASS  0 WARN  1 FAIL` |
| Result | **`RESULT: NO-GO`** |
| Blocker | `[1] test failed (exit 1)` |
| Skipped | Storage verify (no service role in shell); HTTP deploy probes (no `LAUNCH_BASE_URL`) |

---

## Audit area scorecard

| # | Area | Verdict |
|---|------|---------|
| 1 | Branch / HEAD / dirty tree / tags / deploy config | **PASS** |
| 2 | Framework / Node / deps / build commands | **PASS** |
| 3 | Route inventory | **PASS** |
| 4 | Feature flags + defaults | **PASS** |
| 5 | Env var inventory | **PASS** |
| 6 | Supabase migrations / schema (repo) | **PASS** |
| 6b | Remote Supabase apply + live buckets/RLS | **BLOCKED** |
| 7 | Feature implementation status | **PASS** (inventory); several features **Ops BLOCKED** |
| 8 | Doc ↔ code contradictions | **FAIL** |
| 9 | Live-capture history search | **PASS** |
| 10 | Demo → production contamination | **PASS** (with ops caveats) |
| §1 | `npm ci` | **PASS** |
| §1 | `type-check` | **PASS** |
| §1 | `test` | **FAIL** |
| §1 | `lint` | **PASS** |
| §1 | `build` | **PASS** |
| §1 | `preflight:repo` | **FAIL / NO-GO** |
| Deploy | `preflight:closed-beta` / live QA | **BLOCKED** |

---

## Production blockers (ordered)

### P0 — stop ship

1. **Unit tests failing on current working tree** — 4 signup-action failures → `preflight:repo` **NO-GO**.  
2. **Dirty / uncommitted release tree** — modified Spotify/signup files + untracked tests/scripts; baseline is not a clean shippable commit.  
3. **Remote migrations + storage not verified** this audit — SHIP §3–§4 cannot be signed off without Supabase dashboard / `verify-storage.mjs` against the real project.  
4. **Deploy env / demo-mode / live loop not verified** — no `LAUNCH_BASE_URL` run; athlete upload + coach review on production URL still required for closed-beta GO.

### P1 — fast follow before wider beta

1. **Doc drift** — README camera claim, 3-migration narrative, auth-role JWT claim, stale BLOCKERS.  
2. **`.env.local.example` incomplete** vs Spotify/SoundCloud/game/pose/pipeline.  
3. **Empty migration file** `20260511190503_video_rls_storage_hardening.sql` — clarify intent vs superseded by `20260513130000_*`.  
4. **Node version skew** — CI Node 20 vs local 22.11 vs package engine warnings.  
5. **Email delivery unproven** — Supabase SMTP must be confirmed before invite/reset reliance.  
6. **Stripe / analytics** optional for closed beta but required for public launch (SHIP §B).

### P2 — backlog

1. Vitest unhandled `ERR_REQUIRE_ESM` (`@csstools/css-calc`) noise.  
2. Accessibility contrast / Lighthouse (BLOCKERS B-08 remainder).  
3. Multi-device athlete sync (B-07).  
4. Async pipeline robustness / timeouts (B-06 residual).  
5. Constitution architecture diagram refresh.

---

## Systems requiring human dashboard access

| System | Why |
|--------|-----|
| **Vercel** | Env vars, deployment ID, logs, rollback, confirm `NEXT_PUBLIC_*` after rebuild |
| **Supabase Dashboard** | Apply/verify migrations; Auth users/roles; SMTP; Storage buckets/policies; SQL existence checks |
| **Stripe Dashboard** | Products/prices, webhook endpoint, delivery logs (if billing enabled) |
| **DNS / domain registrar** | Canonical host vs `NEXT_PUBLIC_APP_URL` |
| **Email inbox** | Invite + password-reset delivery proof |
| **Spotify / SoundCloud developer consoles** | Client credentials if Music Bank live |
| **Browser private window** | SHIP §5–§6 / runbook Phase 5 gates |

---

## Secrets

No secrets, tokens, or `.env.local` values are recorded in this document.

---

## Next authorized phase

1. **Stabilize tree:** resolve or discard dirty Spotify/signup WIP; either implement signup error mapping to match tests **or** remove untracked failing tests until intended.  
2. Re-run **`npm run preflight:repo`** → require `RESULT: REPO_GO` / exit 0.  
3. Only then authorize **ops phase:** apply full migration set to the intended Supabase project, set Vercel env (`DEMO_MODE=false` explicit), run **`npm run preflight:closed-beta`**, then browser Phase 5 (upload + coach review).  
4. Doc alignment PR (README / BLOCKERS / migration list / auth roles) as a separate non-blocking track after §1 green.

**Stop.** No application code restored or modified in this phase beyond this audit document.
