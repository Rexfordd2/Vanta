# MVP5 Gamified Layer Audit

## Scope and Intent

- MVP5 is **optional** and must remain **feature-flag gated** behind `NEXT_PUBLIC_ENABLE_GAME_MODE`.
- MVP5 is **not** part of closed-beta go/no-go criteria.
- This audit reflects the current codebase state after the prior feature-flag pass, plus current data contracts in athlete analysis/history flows.

## Implemented In Previous Pass

- Added `NEXT_PUBLIC_ENABLE_GAME_MODE=false` to environment examples:
  - `.env.example`
  - `.env.local.example`
- Added typed flag wiring:
  - `src/config/feature-flags.ts` (`FLAGS.gameMode`)
- Gated athlete game-mode navigation:
  - `src/components/nav/athlete-nav.tsx` (Trials nav hidden unless flag is true)
- Gated game-mode route:
  - `src/app/app/trials/page.tsx` (redirects to `/app` when disabled)
- Added game-mode labeling and source visibility in athlete UI:
  - `src/components/athlete/demo-screens.tsx` (conditional Trials sections + tempo/velocity source label)
- Added foundation test coverage for default-off behavior:
  - `src/tests/foundation.test.ts`

## Current Route and Component Surface

- Routes currently tied to MVP5 surface:
  - `src/app/app/trials/page.tsx`
  - `src/app/app/page.tsx` (home contains optional game-mode cards/buttons)
  - `src/app/app/capture/page.tsx` (capture flow uses mission/trial context in UI copy)
  - `src/app/app/session/[sessionId]/page.tsx` (session reward summary)
  - `src/app/app/progress/page.tsx` (progress reward layer in demo-mode branch)
- Primary MVP5 UI implementation:
  - `src/components/athlete/demo-screens.tsx`
- Supporting domain modules already present:
  - `src/modules/trials/index.ts`
  - `src/modules/missions/service.ts`
  - `src/modules/achievements/index.ts`
  - `src/lib/demo-athlete-session.ts`

## Current Completion Snapshot

- Implemented:
  - Rhythm scoring utility + tests.
  - Challenge templates + tests.
  - Challenge attempt normalization + tests.
  - `challenge_attempts` migration file + RLS policy design.
  - Athlete game-mode challenge submission, personal leaderboard, and replay delta.
  - Coach-facing read-only athlete challenge insights (graceful empty fallback when table/data unavailable).
  - Replay breakdown utility/component/tests (no video replay required).
  - Adjustable Metronome (`/app/metronome`) + save path.
  - **Music Bank** — `music_tracks` Supabase table (RLS), manual private tracks, **Spotify metadata import** (**active priority**, embed/external-first, no `preview_url`, manual BPM), **SoundCloud metadata import** (same safety model; **deferred credentials**), **private uploaded MP3** (bucket `music-tracks`, signed playback only), curated app presets, Music Bank UI on Metronome and Just Lift; BPM can override challenge scoring tempo; no public audio; **Stripe unchanged**.
- Remaining non-blocking gaps:
  - **Local `spotify:smoke:ci`:** still needs real **`SPOTIFY_*`** in shell (Production **`vercel env pull`** often yields empty placeholders — **not** an app regression when **`vanta-beta`** search passes).
  - richer coach challenge assignment workflows,
  - optional team-level private challenge aggregates,
  - UX polish from pilot feedback.

## Available Data For Rhythm Scoring (Current Codebase)

- **Real/DB-backed fields available now**
  - `rep_captures.captured_at` and `rep_analyses.analyzed_at` (single event timestamps per rep)
  - `rep_analyses.primary_score`
  - `rep_analyses.raw_output` (may include velocity payloads / motion artifacts)
  - Read path:
    - `src/app/app/actions.ts` (`listAthleteHistoryAction`, result mapping, source labeling)
- **Velocity-derived artifacts (when present)**
  - `src/lib/analysis/velocity-provider.ts`
  - `src/lib/analysis/velocity-metrics.ts`
  - Sources currently modeled: `pose`, `bar_path`, `heuristic`, `demo`, `unavailable`
- **Demo/session artifacts**
  - `src/lib/demo-athlete-session.ts` contains deterministic rep history and trial progression, but not production-grade per-rep timing arrays.

## Data Source Classification For MVP5 Rhythm Today

- **real**
  - `movementScore` from persisted analyses (`primary_score` / mapped movement score)
  - persisted capture/analyze timestamps
- **heuristic**
  - velocity and source fallback when raw outputs are rule-engine derived without robust sensor timing
  - any rhythm estimate inferred from coarse timestamp deltas
- **demo**
  - mock/seeded rep pipelines (`provider: "mock"` and seeded demo history)
- **unavailable**
  - no trustworthy rep-timing sequence (e.g., only one timestamp, missing duration/timing events)
  - low-confidence analyses where precision should be hidden

## Schema Status

- `challenge_attempts` migration file exists:
  - `supabase/migrations/20260429181000_challenge_attempts.sql`
- Includes RLS model:
  - athlete self read/write,
  - assigned coach read-only via `public.is_assigned_athlete(...)`.
- Includes repository and typed model wiring:
  - `src/lib/supabase/repositories/challenge-attempts.ts`
  - `src/lib/supabase/database.types.ts`
  - `src/lib/supabase/types.ts`
- Operational posture:
  - migration is present in repo and confirmed applied on staging (`20260429181000` local/remote aligned),
  - `challenge_attempts` RLS matrix is now validated in staging smoke (athlete self-only write, assigned coach read-only).

## Privacy and RLS Requirements

- Keep challenge attempts private by default:
  - athlete can read/write only own attempts.
  - coach can read attempts only for athletes on their team.
  - admin/internal roles retain existing controlled access.
- Never expose raw private video URLs in MVP5 responses, cards, or leaderboards.
- Use `rep_capture_id` linkage for internal traceability, not direct public media references.
- Preserve current auth middleware and role checks; MVP5 must be additive.

## Deferred Items (Out of Scope)

- Public global leaderboard.
- Friend challenges.
- Social feed or social network mechanics.
- Public video sharing.
- Stripe/billing changes.
- Paid challenges.

## Core Files Changed

- `src/lib/game/rhythm-scoring.ts`
- `src/lib/game/challenge-templates.ts`
- `src/lib/game/challenge-attempts.ts`
- `src/lib/game/personal-leaderboard.ts`
- `src/lib/game/replay-breakdown.ts`
- `src/components/athlete/demo-screens.tsx`
- `src/components/athlete/replay-breakdown.tsx`
- `src/app/app/actions.ts`
- `src/lib/coach-workspace.ts`
- `src/lib/supabase/repositories/coach-state-reader.ts`
- `src/components/coach/coach-screens.tsx`
- `src/lib/supabase/repositories/challenge-attempts.ts`
- `src/lib/supabase/database.types.ts`
- `src/lib/supabase/types.ts`
- `supabase/migrations/20260429181000_challenge_attempts.sql`

## Closed-Beta Position

- MVP5 remains optional and flag-gated.
- Closed-beta readiness for MVP1-4 should remain independent of MVP5 completion.
- Existing closed-beta NO-GO blockers (coach browser login/print-export proof + mailbox evidence) remain separate and are not solved by MVP5 changes.

## 2026-05-02 Validation Addendum

- Staging beta env flag for Just Lift was set to `NEXT_PUBLIC_ENABLE_GAME_MODE=true` and deployed from clean committed source.
- API transport checks are healthy (`/api/health`, `/api/launch/status`, readiness bearer path).
- Dedicated `challenge_attempts` RLS smoke matrix passes all required checks, including denial paths for cross-athlete and unrelated-coach access.
- Browser-authenticated athlete/coach Just Lift walkthrough evidence is incomplete for this run due login-submit automation blocker; this is now the remaining blocker for declaring "Just Lift staging-ready" in this pass.

## 2026-05-02 Phase 4G–4K Completion Addendum

- Browser auth automation blocker resolved: smoke accounts lacked `user_metadata.role`; `staging-auth-rls-smoke.mjs` updated to include it going forward; existing accounts fixed via admin API.
- Authenticated athlete browser smoke confirms:
  - `/app` loads as athlete home with Just Lift nav and "Open Just Lift" button.
  - `/app/trials` loads as "Just Lift | Vanta" with 5 challenge cards and honest empty states.
  - No private video URL exposed.
- Authenticated coach browser smoke confirms:
  - `/coach` and `/coach/athletes` load with assigned-athlete data only.
  - Athlete detail page shows "Just Lift insights (read-only)" with live Tempo Squat attempt data.
  - No unrelated athlete data visible; no write controls in Just Lift section.
- `npm test` → 473/473 PASS; `npm run type-check` → PASS; `npm run smoke:staging` → PASS WITH STAGED ITEMS.
- Just Lift staging-ready declaration: **COMPLETE**. All required browser evidence is now on record.

## 2026-05-02 Phase 6A/6B Addendum — Music + Metronome

### New mode added: Adjustable Metronome
- Route: `src/app/app/metronome/page.tsx` (separate page, `FLAGS.gameMode` gated).
- UI component: `src/components/athlete/metronome-mode.tsx`.
- Domain helpers: `src/lib/game/metronome.ts` (`MetronomeSettings`, `BeatGrid`, `buildBeatGrid`, sanitizers, beat-grid utilities).
- Navigation: "Modes" entry added to `/app/trials` Just Lift screen; challenge cards unchanged.
- Persistence: uses existing `challenge_attempts` table via `submitChallengeAttemptAction` with slug `metronome-free`; effective BPM consistent between scoring and saved row.
- Architecture plan: `docs/JUST_LIFT_MUSIC_BANK_PLAN.md` created with full Music Bank roadmap.

### Phase 6B save-path fix
- **Blocker resolved:** `metronome-free` was not registered in `challenge-templates.ts`; `submitChallengeAttemptAction` rejected unknown slugs via `listChallengeTemplates(true)` returning no match, producing `{ ok: false, error: "Challenge template is unavailable." }`.
- **Fix:** `metronome-free` added as active template (`id: metronome-free`, `exerciseType: custom_other`, `targetBpm: 60`, `scoringMode: rhythm`, `difficulty: beginner`, `movementPattern: custom`).
- **BPM range decision:** canonical product range is **20–240 BPM** (fallback 60). `rhythm-scoring.ts` updated to apply the same clamp as `metronome.ts` and `challenge-attempts.ts`; all enforcement points are now consistent.
- **Save path (end-to-end):** `metronome-mode.tsx` → `submitChallengeAttemptAction` → `normalizeChallengeAttempt` → `createChallengeAttempt` → `challenge_attempts`. `rawOutput.metronomeSettings` preserved in `raw_output` column.
- **Leaderboard / replay:** personal leaderboard and `getChallengeReplayBreakdown` are slug-agnostic; `metronome-free` attempts appear correctly after save.
- **Coach read path:** `listChallengeAttemptsForAthletes` returns all attempts for assigned athletes; `metronome-free` rows surface in coach workspace without any slug filter or new policy.

### Test coverage (Phase 6B/6C)
- `src/tests/metronome.test.ts` — 47 tests: invalid BPM clamping, beat interval math, target rep duration, score timing against beat grid, custom metronome challenge attempt normalization, **scoring BPM range enforcement**.
- `src/tests/challenge-templates.test.ts` — 7 tests: updated template count (6), `metronome-free` registration and server-validator pattern.
- `src/tests/personal-leaderboard.test.ts` — 6 tests: metronome-free grouping, best score, replay, mixed-challenge leaderboard.
- `src/tests/replay-breakdown.test.ts` — 4 tests: metronome-free replay with `metronomeSettings` in rawOutput.
- `npm test` → 526/526 PASS; `npm run type-check` → PASS; `npm run build` → PASS.

### Route surface update
| Route | Status |
|---|---|
| `/app/metronome` | Added — Adjustable Metronome Mode |
| `/app/trials` | Unchanged — Just Lift challenge cards |

### Privacy / RLS
- Metronome attempts use existing `challenge_attempts` table and RLS.
- Athlete self-access for private challenge data; no public/global leaderboard.
- **Phase 6D:** private `music-tracks` Storage bucket with owner-scoped policies; no public object URLs; playback via short-lived signed URLs only.
- No private **video** URLs introduced by Music Bank surfaces.

### Deferred (explicit)
- **Spotify Web Playback SDK** and non–client-credentials OAuth in MVP remain **out of scope** (embed/external + manual BPM only). **Staging:** **`vanta-beta`** @ **`2c4884b`** — search/import smoke **PASS** (`docs/STAGING_SMOKE_RESULTS.md`). **`spotify:smoke:ci`** locally **blocked** without **`SPOTIFY_*`**.
- **SoundCloud:** Phase **6F** — **code retained**; **staging priority deferred** vs Spotify; **pending** **`SOUNDCLOUD_*`** for live API (§1.5b); **not connected** copy when unset.
- Copyright-free / AI music bank automation: deferred to Phase 6E+ (**unchanged**).
- Stripe/billing: still deferred and untouched.

## 2026-05-03 Phase 6D — Uploaded MP3 (code complete)

- **Storage:** `music-tracks` private bucket migration; owner-only Storage RLS; optional env `SUPABASE_MUSIC_TRACKS_BUCKET`.
- **App:** `uploadMp3MusicTrackAction`, `getMusicTrackSignedPlaybackUrlAction` (~60s), Music Bank upload UI + optional preview; `music_tracks` rows `provider=uploaded_mp3`, `playback_type=upload`, manual BPM; rights acknowledgement required.
- **Tests/smoke:** `src/tests/uploaded-track-validation.test.ts`; `npm run music-upload:smoke`.
- **Still not shipped:** SoundCloud **live staging API** until **`SOUNDCLOUD_*`**; Stripe checkout enablement; BPM auto-detect; waveform; AI catalog; public sharing.
- **Staging verification:** **DB + `music-upload:smoke` PASS**; **Phase 6D.4** redeploy — live **`vanta-beta` `/app/metronome`** shows **Upload MP3** UI; MCP browser: no-file submit + BPM sync **PASS**; file-based upload/preview/delete **manual / Playwright** (not MCP).

## 2026-05-03 Phase 6C.2 — Music Bank staging + RLS/browser smoke

- **Staging DB:** `public.music_tracks` live (`supabase db push`: `20260503120000_music_tracks.sql`); **`music_bank_tracks` legacy catalog untouched** by that migration (also applied sibling `20260502130000_*` where pending).
- **RLS smoke:** `npm run music-tracks:rls-smoke` → **PASS** (own CRUD vs peer isolation, presets readable, anon reads zero rows).
- **Browser:** authenticated athlete `/app/metronome` — manual track add/select/delete, BPM sync via **Use BPM for Metronome**, save attempt after score (**PASS**); UI disclaims playback (manual foundation).
- **Gates:** `npm test` 540 PASS; `npm run build` / `npm run type-check` PASS; `npm run smoke:staging` PASS WITH STAGED ITEMS (readiness degraded for missing Stripe vars — unchanged policy).
- **Note (post–6D.4):** **Uploaded MP3** storage + **`music-upload:smoke`** **PASS**; **browser** shows **Upload MP3** on **`vanta-beta`** after prod deploy; full file workflow **manual** or **Playwright** (see `docs/STAGING_SMOKE_RESULTS.md` Phase 6D.4).

---

## Grade Clip + Just Lift UX audit (2026-05-04)

### Athlete flow (post-fix)
1. Athlete opens /app/grade (or taps "Grade Clip" in nav).
2. Selects movement + camera angle.
3. Uploads clip or opens live camera.
4. Progress: **Uploading N%** ? **Grading�** ? redirect to /app/processing/[repId].
5. Processing page polls until status = complete or failed.
6. Result page: score, primary fault, primary cue, beta-score banner if heuristic.
7. Result page: "Use this result in Just Lift" (when gameMode enabled).
8. Just Lift: simplified tabs, mode cards, Score Attempt section.

### Score source labels (Just Lift)
| Source | Label | When |
|--------|-------|------|
| elocity | Velocity | velocityAvgMps present |
| demo | Demo | demo mode |
| heuristic | Heuristic | fallback/no pose frames |
| unavailable | Unavailable | no candidates |

### NEXT_PUBLIC_ENABLE_GAME_MODE
Set to 	rue on Vercel to enable Just Lift (/app/trials). Without it, the route redirects to /app and the nav item is hidden. This is intentional � Just Lift is opt-in for beta cohorts.
