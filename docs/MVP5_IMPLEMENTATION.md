# MVP5 Implementation Notes

## Status

- MVP5 remains optional and feature-flag gated via `NEXT_PUBLIC_ENABLE_GAME_MODE`.
- Product-facing mode naming is now **Just Lift** (replacing “Vanta Trials” / “Lift to the Beat” in UI copy).
- Closed-beta readiness for MVP1-4 remains independent of MVP5.
- Stripe/billing is intentionally untouched.

## Implemented Scope

- Game-mode flag and route/nav gating:
  - `src/config/feature-flags.ts`
  - `src/components/nav/athlete-nav.tsx`
  - `src/app/app/trials/page.tsx`
- Challenge templates:
  - `src/lib/game/challenge-templates.ts`
  - `src/tests/challenge-templates.test.ts`
- Rhythm scoring utility:
  - `src/lib/game/rhythm-scoring.ts`
  - `src/tests/rhythm-scoring.test.ts`
- Challenge-attempt normalization:
  - `src/lib/game/challenge-attempts.ts`
  - `src/tests/challenge-attempts.test.ts`
- Private personal leaderboard + replay helpers:
  - `src/lib/game/personal-leaderboard.ts`
  - `src/tests/personal-leaderboard.test.ts`
- Challenge-attempt persistence:
  - `supabase/migrations/20260429181000_challenge_attempts.sql` (local migration file only)
  - `src/lib/supabase/database.types.ts`
  - `src/lib/supabase/types.ts`
  - `src/lib/supabase/repositories/challenge-attempts.ts`
  - `src/app/app/actions.ts` (submit/list leaderboard/replay actions)
- **Music Bank (manual + uploaded MP3 + app presets)** — `public.music_tracks`:
  - Migrations: `supabase/migrations/20260503120000_music_tracks.sql`, `supabase/migrations/20260504000000_music_tracks_storage_bucket.sql`, `supabase/migrations/20260505120000_music_tracks_provider_spotify.sql` (`provider=spotify` on `music_tracks`)
  - Types / validation: `src/lib/music/music-track-types.ts`, `src/lib/music/music-track-validation.ts`, `src/lib/music/uploaded-track-validation.ts`
  - Repository: `src/lib/supabase/repositories/music-tracks.ts`, `src/lib/supabase/repositories/music-track-uploads.ts`
  - Storage helpers: `src/lib/supabase/storage.ts`, `getMusicTracksBucket()` in `src/lib/supabase/env.ts` (optional env `SUPABASE_MUSIC_TRACKS_BUCKET`)
  - Server actions: `createManualMusicTrackAction`, `uploadMp3MusicTrackAction`, `getMusicTrackSignedPlaybackUrlAction`, **`getSpotifyMusicBankStatusAction`**, **`searchSpotifyTracksAction`**, **`importSpotifyTrackAction`**, **`getSoundCloudMusicBankStatusAction`**, **`searchSoundCloudTracksAction`**, **`importSoundCloudTrackAction`**, `listMyMusicTracksAction`, `listAppPresetMusicTracksAction`, `deleteMyMusicTrackAction` (deletes Storage object for `uploaded_mp3` when present) in `src/app/app/actions.ts`
  - Spotify (metadata/embed/external-first, **active staging priority**): `src/lib/spotify/spotify-config.ts`, `spotify-types.ts`, `spotify-client.ts` (Client Credentials; **no** `preview_url` / Spotify audio URLs stored or returned from normalization)
  - SoundCloud (metadata/embed-first, **deferred** vs Spotify keys): `src/lib/soundcloud/soundcloud-config.ts`, `soundcloud-types.ts`, `soundcloud-client.ts`
  - UI: `src/components/athlete/music-bank-panel.tsx`; wired in `metronome-mode.tsx` and `demo-screens.tsx` (Just Lift)
  - Tests: `src/tests/music-track-validation.test.ts`, `src/tests/uploaded-track-validation.test.ts`, `src/tests/music-tracks-repository.test.ts`, **`src/tests/soundcloud-config.test.ts`**, **`src/tests/soundcloud-client.test.ts`**
  - Smoke: `npm run music-upload:smoke` → `scripts/music-upload-smoke.mjs`; **`npm run soundcloud:smoke`** → `scripts/soundcloud-smoke.mjs` (optional API readiness; never prints secrets)
- Athlete Just Lift UI integration:
  - `src/components/athlete/demo-screens.tsx`
- Replay breakdown:
  - `src/lib/game/replay-breakdown.ts`
  - `src/components/athlete/replay-breakdown.tsx`
  - `src/tests/replay-breakdown.test.ts`
- Coach read-only challenge insights:
  - `src/lib/coach-workspace.ts`
  - `src/lib/supabase/repositories/coach-state-reader.ts`
  - `src/components/coach/coach-screens.tsx`
  - `src/tests/coach-review-flow.test.ts`

## Data and Privacy Model

- Challenge attempts are athlete-owned rows.
- Coaches can read only via assigned-athlete relationship (`public.is_assigned_athlete(...)`).
- No public/global leaderboard table or endpoint exists.
- No private video URLs are persisted or exposed through MVP5 surfaces.

## Operational Notes

- **2026-05-04 Spotify staging — market + search limit:** **`ca86bb9`** fixes invalid **`SPOTIFY_MARKET`** (**`UK`→`GB`**, reject **`from_token`** for client-credentials, ISO allowlist). Follow-on **`2c4884b`** caps **`GET /v1/search`** **`limit`** at **10** (Web API documented max); **`limit=15`** caused **`search_http_error` / HTTP 400 / `spotifyErrorHint`:** **`Invalid limit`** on deploy **`dpl_FnJWDLa2gTCeLBRogZkPLNfiNWiD`** even when **`spotifyMarket`** was **`null`**. **Production alias `vanta-beta`** now **`dpl_BPymWFPEPDv9RWoTrRpdcCD5QS6r`** @ **`2c4884b`** — browser metronome search/import smoke **PASS**. **`npm run spotify:smoke:ci`** remains **local-env blocked** without **`SPOTIFY_*`**. **`GET /api/internal/spotify-probe`** correct Bearer **not exercised** here (no local **`INTERNAL_READINESS_SECRET`**). See **`docs/STAGING_SMOKE_RESULTS.md`**.
- `challenge_attempts` migration is now confirmed applied on staging (local/remote migration list in sync).
- Staging RLS matrix for `challenge_attempts` is now exercised with dedicated smoke checks:
  - athlete own read/insert allowed
  - cross-athlete read/insert denied
  - assigned coach read allowed
  - unrelated coach read denied
- Coach challenge read surface still degrades safely when rows are absent.

## Deferred

- Public global leaderboard.
- Friend challenges.
- Social feed.
- Public video sharing.
- Paid challenges.
- Any Stripe/billing coupling.
- **Spotify Web Playback SDK** and richer OAuth flows beyond Client Credentials remain **out of MVP** scope (embed/external playback only).
- **SoundCloud** — **Phase 6F code retained** (`81042bd` lineage): same embed/external-first rules; **deferred staging priority** vs Spotify — needs **`SOUNDCLOUD_*`** for live API (`npm run soundcloud:smoke`; §1.5b).
- ~~**Uploaded MP3** music bank path~~ **Shipped in Phase 6D** (private bucket + signed playback only; no public URLs).
- Royalty-free / **AI** auto-catalog ingestion.

## Closed-Beta Separation

- MVP5 is optional and non-blocking for closed-beta launch.
- Existing NO-GO blockers remain operational:
  - coach browser login/print-export evidence,
  - mailbox receipt evidence.
- MVP5 does not alter those blocker tracks and should not be used as readiness criteria.

## 2026-05-01 Hotfix Notes

- Athlete home runtime break fixed by filtering invalid legacy movement ids during athlete-state hydration.
- Just Lift staging mismatch fixed by switching feature-flag reads to static `process.env.NEXT_PUBLIC_*` access so client bundles receive `NEXT_PUBLIC_ENABLE_GAME_MODE` correctly.
- Browser re-smoke after redeploy confirms:
  - `/app` no longer falls back with `athletePrompt` error.
  - `/app/trials` renders the enabled Just Lift experience when flag is true.

## 2026-05-02 Phase 4D/4E/4F Notes

- `NEXT_PUBLIC_ENABLE_GAME_MODE` was set to `true` in Vercel production env for the beta alias deployment.
- Clean-source production redeploy completed from detached `HEAD` (`e9b625d760e4dc624c270cf4f2f718d0d963b2e8`).
- API probes passed (`/api/health`, `/api/launch/status`, readiness with bearer).
- Authenticated browser Just Lift walkthrough for athlete + coach remains blocked in automation due login-submit execution not producing auth network requests in the test session.
- Overall MVP5 status for this pass: persistence and RLS are validated; browser evidence for full athlete/coach Just Lift UX remains pending.

## 2026-05-02 Phase 4G–4K Notes

- Smoke script wiring restored: `"smoke:staging": "node scripts/smoke-check.mjs"` added to `package.json`.
- Browser auth blocker diagnosed: smoke accounts lacked `user_metadata.role` (only `app_metadata.role`); middleware reads `user_metadata.role` via `getSessionRole`. All four smoke accounts updated via admin API; `staging-auth-rls-smoke.mjs` updated to include `user_metadata.role` in future runs.
- Athlete browser smoke: login → `/app` authenticated; `/app/trials` renders enabled Just Lift with 5 challenge cards; honest empty states for result/leaderboard/replay; no private video URLs.
- Coach browser smoke: login → `/coach` authenticated; `/coach/athletes` shows only assigned athlete; athlete detail shows "Just Lift insights (read-only)" with live Tempo Squat attempt; no unrelated athlete data; no private video URLs.
- Overall MVP5 status: **staging-ready**. Persistence, RLS, and browser evidence for full athlete/coach Just Lift UX are all validated.

## 2026-05-02 Phase 6A/6B Notes — Music + Adjustable Metronome

### Phase 6A: Architecture documentation
- Created `docs/JUST_LIFT_MUSIC_BANK_PLAN.md`: full music bank architecture plan covering current Just Lift state, three mode types (Metronome, Song Sync, Challenge), Music Bank data model, rights/safety model, BPM sync model, phased roadmap (6B–6G), future env var placeholders, SoundCloud constraints, and hard guardrails.

### Phase 6B: Adjustable Metronome Mode implemented
- **Domain helpers:** `src/lib/game/metronome.ts` — deterministic types (`MetronomeSettings`, `BeatGrid`), BPM/subdivision/phase sanitization, `buildBeatGrid`, `getBeatIndex`, `getRepIndex`, `isOnBeat`. BPM range (20–240, fallback 60) aligned with `challenge-attempts.ts`.
- **Athlete UI:** `src/components/athlete/metronome-mode.tsx` — BPM slider + manual input, subdivision selector (1/1, 1/2, 1/4), beats-per-rep, movement phase, start/pause/reset with stable Web Audio scheduler, visual pulse, beat counter, rep marking, score attempt via `computeRhythmScore`, save via `submitChallengeAttemptAction` with effective BPM in payload.
- **Route:** `src/app/app/metronome/page.tsx` — separate page, `FLAGS.gameMode` gated, consistent with existing Just Lift behavior.
- **Navigation link:** `src/components/athlete/demo-screens.tsx` — "Modes" section linking to `/app/metronome` added above challenge cards; existing challenge flow unchanged.
- **Persistence:** effective metronome BPM is used in both `computeRhythmScore` and `submitChallengeAttemptAction` payload; slug `metronome-free`, exercise type `custom_other`; demo-mode save guard preserved.
- **Challenge template registered (Phase 6B fix):** `metronome-free` added to `src/lib/game/challenge-templates.ts` as an active template (`id: metronome-free`, `exerciseType: custom_other`, `targetBpm: 60`, `scoringMode: rhythm`, `difficulty: beginner`). This resolves the server-side save blocker where `submitChallengeAttemptAction` rejected unknown slugs via `listChallengeTemplates(true)`.
- **BPM range alignment (Phase 6B fix):** `src/lib/game/rhythm-scoring.ts` now applies the same 20–240 clamp + fallback-60 behavior as `metronome.ts` and `challenge-attempts.ts`. All BPM enforcement points are consistent.

### Phase 6B: Save path — end-to-end verified
- `metronome-mode.tsx` → `submitChallengeAttemptAction` → `normalizeChallengeAttempt` → `createChallengeAttempt` → `challenge_attempts` row. Slug `metronome-free` now passes template validation.
- `rawOutput.metronomeSettings` is preserved through normalization and persisted in `raw_output`.
- Personal leaderboard and recent attempts filter by `challengeSlug === "metronome-free"` — works generically via existing `listPersonalChallengeAttemptsAction` / `listPersonalChallengeLeaderboardAction`.
- Replay breakdown renders for metronome attempts via `buildReplayBreakdown` (slug-agnostic).
- Coach assigned read path: `listChallengeAttemptsForAthletes` returns all attempts including `metronome-free` for assigned athletes; no slug exclusion. RLS unchanged.

### Phase 6B: Tests
- `src/tests/metronome.test.ts` — 47 tests: BPM sanitization/clamping, beats-per-rep/subdivision/movement-phase sanitization, `buildBeatGrid` math, beat/rep index progression, on-beat detection, score timing against beat grid, custom metronome challenge attempt normalization, **scoring BPM range enforcement** (clamping at 20/240, fallback for invalid).
- `src/tests/challenge-templates.test.ts` — 7 tests: updated count (6 templates), `metronome-free` BPM pin, **`metronome-free` registration and server validation pattern** tests.
- `src/tests/personal-leaderboard.test.ts` — 6 tests: **metronome-free leaderboard grouping, best score, replay, mixed-challenge** tests added.
- `src/tests/replay-breakdown.test.ts` — 4 tests: **metronome-free replay with `metronomeSettings` in rawOutput** added.
- `npm test` → 526/526 PASS; `npm run type-check` → PASS; `npm run build` → PASS.

### Deferred (Phase 6B scope boundary vs later roadmap)
- SoundCloud API integration — deferred to Phase 6F (**unchanged**).
- Copyright-free / AI-generated Music Bank automation — deferred to roadmap Phase 6E+.
- Stripe/billing — deferred, unchanged.
- No SoundCloud credentials added.
- ~~Uploaded MP3 private storage~~ **Delivered in Phase 6D** (this doc addendum).

## 2026-05-03 Phase 6C.2 — Manual Music Bank staging verification

- Staging migrations applied via linked `supabase db push`: `20260502130000_music_bank_tracks.sql` + `20260503120000_music_tracks.sql`; legacy `music_bank_tracks` unchanged by the latter.
- Automated RLS regression: `npm run music-tracks:rls-smoke` (**PASS**); script: `scripts/music-tracks-rls-smoke.mjs`.
- Athlete browser smoke (`https://vanta-beta.vercel.app/app/metronome`): Music Bank CRUD, **Use BPM for Metronome**, metronome save with selected track (**PASS**); no fake audio playback beyond click track.
- Deploy: `vercel deploy --prod --yes`; health + launch/status probes **PASS**; `/api/launch/status` does not currently expose `appVersion` (compat smoke warns).
- `npm test` (540 PASS), `npm run type-check`, `npm run build`, `npm run smoke:staging` (with bearer for readiness): **PASS** / PASS WITH STAGED ITEMS (billing + Stripe readiness items **deferred**).
- **SoundCloud** and **Stripe** remain **deferred**; **uploaded MP3** was still deferred at 6C.2 verification time (**Phase 6D** below implements uploads).

## 2026-05-03 Phase 6D — Private uploaded MP3 Music Bank

- Storage: migration `20260504000000_music_tracks_storage_bucket.sql` — bucket id **`music-tracks`**, non-public, owner-scoped Storage RLS (`storage_path_athlete_id(name) = auth.uid()`), MIME allow-list, 20 MB object limit.
- Data model: reuse `public.music_tracks` — uploads use `provider = uploaded_mp3`, `playback_type = upload`, `storage_path = <object path in bucket>`, `rights_status = user_provided`, `visibility = private`, **manual BPM** (optional row; required only for Metronome / Just Lift sync).
- Server: `uploadMp3MusicTrackAction` (FormData: title, artist, optional bpm, file, rights acknowledgement); `getMusicTrackSignedPlaybackUrlAction` returns **~60s** signed URL (not stored). No service-role exposure to the client; `created_by` comes from the session only.
- UI: Music Bank **Upload MP3** section + optional HTML5 preview after loading a signed URL.
- Automated tests: **554** PASS including `uploaded-track-validation` suite; `npm run type-check` / `npm run build` PASS.
- **Not in scope:** SoundCloud, Stripe, public/global leaderboard, paid challenges, AI music, copyright-free claims, BPM auto-detection, waveform, durable public audio URLs.
- **Staging:** migration applied + **`npm run music-upload:smoke` PASS**; **Phase 6D.4** prod deploy + live **Upload MP3** UI on **`vanta-beta`** — see `docs/STAGING_SMOKE_RESULTS.md` §6D.4.

## 2026-05-04 Phase 6D.2 — Uploaded MP3 staging verification (checkpoint)

- **Migration SQL audit:** **`auth.uidCR()` does not exist in repo** (report typo); policies use **`auth.uid()`**. Owner-only Storage path check uses **`storage_path_athlete_id`** (existing helper). Migration is consistent with **`audio/mpeg` + `audio/mp3`**, 20 MB cap, **`public=false`**, **`authenticated`**-only roles.
- **`npm run smoke:staging`:** skipped/failed until **`STAGING_BASE_URL`** set in shell (see `scripts/smoke-check.mjs`).
- **`npm run music-upload:smoke`:** observed **`Bucket not found`** against linked `.env.local` project until **`20260504000000`** applied — treat as blocker for declaring MP3 path staging-ready.
- **Browser upload smoke:** athlete checklist (rights gate, MIME/size rejections, preview via signed URL, BPM → metronome save, delete) still **manual / pending**.
- **Local gates rerun:** **`npm test` 554 PASS**; **`npm run type-check` / `npm run build`** **PASS**.
- **SoundCloud** / **Stripe** remain **deferred**.

## 2026-05-04 Phase 6D.3 — Uploaded MP3 staging storage applied + verified

- **Project targeting:** Supabase CLI **linked** project **Vanta** (`puwjpnmlfwaxtrjtxxsj`) matches **`.env.local`** `NEXT_PUBLIC_SUPABASE_URL` host; branch **`chore/source-control-stabilization`**, clean tree at verification time.
- **Migration:** **`supabase db push`** applied **`20260504000000_music_tracks_storage_bucket.sql`** only (non-destructive bucket upsert + Storage policies); no public bucket, no table drops.
- **Bucket (Storage API):** **`music-tracks`** exists; **`public: false`**; **`file_size_limit: 20971520`**; **`allowed_mime_types`:** `audio/mpeg`, `audio/mp3` (matches migration).
- **Policies:** defined in migration — **`authenticated`** only; path predicate **`public.storage_path_athlete_id(name) = auth.uid()`** on CRUD; no anon; no public read/write. **`supabase db dump --linked`** unavailable without Docker locally; RLS behavior covered by **`music-upload:smoke`**.
- **`npm run smoke:staging`** (with `STAGING_BASE_URL=https://vanta-beta.vercel.app`, readiness secret loaded from **`.env.local`**): **PASS WITH STAGED ITEMS** (`4 PASS / 6 WARN / 0 FAIL`); readiness **401** — local **`INTERNAL_READINESS_SECRET`** likely differs from Vercel (staged only).
- **`npm run music-upload:smoke`:** **PASS** (upload, signed URL for owner, peer/anon blocked, cleanup).
- **Browser (`vanta-beta` `/app/metronome`):** snapshot search found **no “MP3”**; Music Bank copy still **manual-only / no playback** — **deploy likely behind repo**; full athlete upload checklist **deferred to post-redeploy**.
- **Repo gates (rerun):** **`npm test` 554 PASS**; **`npm run type-check` PASS**; **`npm run build` PASS** (non-blocking ESLint warnings in listed test files).
- **SoundCloud** / **Stripe** remain **deferred**.

## 2026-05-04 Phase 6D.4 — Beta redeploy + browser verification (uploaded MP3 UI)

- **Deploy:** Branch **`chore/source-control-stabilization`** at **`e27c2f9`**; **`vercel deploy --prod --yes`** refreshed **`https://vanta-beta.vercel.app`**; **`appVersion`** on `/api/health` matches **`e27c2f9`**.
- **Live UI:** **`/app/metronome`** shows **Upload MP3** (file input for MP3, rights checkbox, title/artist/BPM, **Your tracks**, **Load preview (signed URL, ~60s)** for uploads).
- **Browser (Cursor MCP):** Submit upload with no file → **“Choose an MP3 file.”** (**PASS**). Preset **Groove 100** + **Use BPM for Metronome** → metronome BPM **100** (**PASS**). Full MP3 attach / rights-without-check / invalid type / preview audio / browser delete: **not automated here** (`<input type="file">`); **`music-upload:smoke`** covers upload, signed URL rules, isolation, delete.
- **Automated:** **`npm run smoke:staging`** **PASS WITH STAGED ITEMS** (`4 PASS / 6 WARN / 0 FAIL`; readiness **401** — local vs Vercel secret staged); **`music-upload:smoke` PASS**; **`npm test` 554**; **`npm run build` / `npm run type-check` PASS**.
- **SoundCloud** / **Stripe** remain **deferred**.

## 2026-05-04 Phase 6F — SoundCloud Music Bank foundation (code)

- **App:** `src/lib/soundcloud/*`; server actions `getSoundCloudMusicBankStatusAction`, `searchSoundCloudTracksAction`, `importSoundCloudTrackAction`; Music Bank UI SoundCloud search + URL resolve + import (**manual BPM**); **`rights_status=restricted`**, **`visibility=private`**, **`preview_url`** cleared for SoundCloud rows; embed only via official **`w.soundcloud.com`** widget when user opts in; **`raw_metadata.soundcloud`** holds **`provider_track_id`** only (no tokens/stream URLs).
- **Tests:** `soundcloud-config`, `soundcloud-client`, `music-track-validation` SoundCloud cases; repo gates at foundation commit: **`npm test` / `type-check` / `build`** PASS.
- **Not in scope:** direct SoundCloud streaming in Vanta, storing stream/transcode URLs, copyright-free claims, Stripe.

## 2026-05-04 Phase 6F.2 — SoundCloud staging deploy + smoke tooling (credentials pending)

- **Prod deploy:** `vercel deploy --prod --yes` → **READY**; **`https://vanta-beta.vercel.app`** aliased; deployment id **`dpl_2uBSUvax7a3pgTp38Tyb558c3TZj`**; **`GET /api/health`** → **`appVersion` `81042bd…`** (SoundCloud foundation **live** on beta).
- **Launch/status:** **`billing.status: disabled`**; Stripe remains **deferred**; **`configuredAppOrigin`:** `https://vanta-beta.vercel.app`.
- **SoundCloud env on Vercel:** **`SOUNDCLOUD_CLIENT_ID`** + **`SOUNDCLOUD_CLIENT_SECRET`** — **owner must add** in Vercel project env (**Production** + **Preview** as needed); optional future **`SOUNDCLOUD_REDIRECT_URI`** (`https://vanta-beta.vercel.app/api/soundcloud/callback`) per `docs/deployment/ENVIRONMENT.md` §1.5b; **this session did not read or print secret values**; presence on Vercel is **not machine-verified from the repo**.
- **Automated helper:** `npm run soundcloud:smoke` (`scripts/soundcloud-smoke.mjs`) — client-credentials token + search (`--query=…`); asserts normalized results exclude stream/transcode fields; **SKIP PASS** when local env lacks secrets; **`--require`** exits **1** if secrets missing (CI gate).
- **Local/workspace run:** `soundcloud:smoke` → **SKIP** (no **`SOUNDCLOUD_*`** in merged `.env*` here) — **expected** until owner drops secrets into a secure env file or CI secret store.
- **Staging browser SoundCloud import checklist** (search → manual BPM → import → Metronome BPM → embed toggle → delete): **not executed end-to-end** — **`SOUNDCLOUD_*`** absent on **`vanta-beta`** (Music Bank shows **not connected** + missing env **names**); **partial MCP:** hard-refresh **`/app/metronome`** confirms SoundCloud section + **not copyright-free** copy + safe disconnected state (**PASS**). Full flow **after** Vercel secrets + redeploy.
- **RLS:** `npm run music-tracks:rls-smoke` **PASS** (manual tracks + isolation); **SoundCloud row shape** (**`provider=soundcloud`**, **`playback_type`** embed/external, **`rights_status=restricted`**, **`preview_url` null**, **`storage_path` null**, **`raw_metadata`** sans secrets/streams) enforced in **`importSoundCloudTrack`** + validation tests — **live row audit** after first staging import still **manual**.
- **Gates:** **`npm test` 564 PASS**; **`npm run build`** PASS; **`npm run type-check`** PASS (run **after** `next build` so `.next/types` exists); **`npm run smoke:staging`** (**`STAGING_BASE_URL=https://vanta-beta.vercel.app`**) **PASS WITH STAGED ITEMS** (`4 PASS / 5 WARN / 0 FAIL`); **`music-upload:smoke` PASS**.

---

## MVP5 Phase: Grade Clip Flow + Just Lift UX (2026-05-04)

### Shipped
| Feature | File(s) | Status |
|---------|---------|--------|
| Upload MIME extension fallback | src/lib/uploads/upload-validation.ts | ? |
| Clear upload error copy | src/lib/uploads/upload-errors.ts | ? |
| Grading phase progress indicator | src/components/athlete/demo-screens.tsx | ? |
| /app/grade route (Grade Clip hub) | src/app/app/grade/page.tsx, src/components/athlete/grade-clip-screen.tsx | ? |
| /app/capture ? /app/grade redirect | src/app/app/capture/page.tsx | ? |
| "Grade Clip" athlete nav item | src/components/nav/athlete-nav.tsx, src/config/brand.ts | ? |
| Live capture (MediaRecorder) | src/lib/capture/media-recorder.ts | ? |
| Just Lift simplified UX | src/components/athlete/demo-screens.tsx | ? |
| Beta score banner on result screen | src/components/athlete/result-screen.tsx | ? |
| "Use in Just Lift" bridge on result | src/components/athlete/result-screen.tsx | ? |
| Grade Clip flow tests (43 new) | src/tests/grade-clip-flow.test.ts | ? |

### Gates
- 
pm test: **627 PASS**
- 
pm run build: **PASS**
- 
pm run type-check: **PASS**

### Architectural note � heuristic scoring in beta
All uploaded clips go through productionHybridAdapter ? manualReviewFallback because no pose frames are supplied to orchestrateAnalysis. This means every uploaded clip receives a heuristic score (confidence � 25). This is labeled explicitly in the UI: "Beta score � useful for practice, not final measurement." Pose-based scoring requires a future CV pipeline.

### Stripe
Still deferred. No billing changes.
