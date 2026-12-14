# Vanta V2 — Reconciled Feature Map

> **Status:** Phase 1–7 working inventory (V2 branch `feat/vanta-v2-motion-capture-engine`).
> **Baseline:** `main` @ `f5e2b4029c9c1fa4429239edc3fd42442601a602` (2026-10-07), verified at branch creation.
> **Sources of truth:** code registries listed per section. `docs/VANTA_V1_SCOPE.md` remains the frozen V1 production contract; nothing here widens it.

## Status vocabulary

| Status | Meaning |
|--------|---------|
| **Implemented** | In the default production path with flags at their defaults. |
| **Gated** | Code exists; hidden behind a flag that defaults off (`NEXT_PUBLIC_ENABLE_GAME_MODE`, `NEXT_PUBLIC_ENABLE_LIVE_CAMERA`, `NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE`). |
| **Proxy-based** | Scored through another movement's profile (`src/lib/game/challenge-movement-map.ts`). Results are not a dedicated assessment of that exercise. |
| **Deferred** | Named in plans/docs; no shipping implementation. |
| **Unavailable** | Explicitly not measurable with the current hardware/method; the product says so. |

---

## 1. Capture and analysis infrastructure

| Capability | Status | Where | Notes (verified) |
|------------|--------|-------|------------------|
| Upload-first grade path | Implemented | `components/athlete/grade-clip-screen.tsx`, `/app/grade` (`/app/capture` redirects here) | Every camera game mode and Arena camera game routes through `/app/grade` with `gameModeId`/`challengeId`/`arenaGame` params, so this is the single capture integration point. |
| Client MediaPipe pose (V1) | Implemented | `lib/capture/extract-client-pose-frames.ts` | IMAGE-mode Pose Landmarker **lite**, seek → canvas → detect. |
| V1 sampling limits | Implemented | `lib/capture/pose-stage-budgets.ts`, `pose-adaptive-sampling.ts` | **Actual code:** 16 initial samples (first-step: phase-biased; others: uniform), +8 refinement only for first-step when < 5 frames, hard max **28** samples per clip. `docs/VANTA_ANALYSIS_PIPELINE.md` still says "≤ ~6 fps, max 72 frames" — that is stale. On a 3 s clip V1 analyses ~5 frames/s; on a 10 s clip ~1.6 frames/s. |
| V1 frame timestamps | Implemented | same | Stored `timestampMs` is the **requested** seek time, not the decoded frame time. |
| Self-hosted MediaPipe assets | Implemented | `scripts/sync-mediapipe-assets.mjs`, `/mediapipe/*` | Lite model only (`pose_landmarker_lite.task`, float16/1). |
| Pose sidecar contract | Implemented | `lib/capture/pose-sidecar-contract.ts` | Strictly increasing timestamps, finite values, ≤ 4.5 MB serialized. |
| Joint-map observability / phase evidence | Implemented (non-scoring layers) | `modules/joint-map/*` | Phase/temporal/provenance do not change scoring formulas or weights. |
| Live camera record | Gated (`liveCamera=false`) | `media-recorder.ts`, `capture-joint-map-overlay.tsx` | VIDEO-mode landmarker for readiness overlay only; grading uses post-record extraction. |
| **V2 motion capture engine** | **Gated (`v2MotionCapture=false`, forced off on Vercel production)** | `lib/motion-capture/*` | Phase 1 deliverable. Adaptive two-pass dense sampling, presented-frame timestamps, provider abstraction, per-region coverage, missing-frame ledger. Feeds the unchanged V1 sidecar/scoring through `legacy-extraction-bridge.ts`. Picks the athlete's pose by size and sets aside duplicate detections (`pose-selection.ts`). Measured on one real clip with the real model: 183 tracked frames at 25 Hz vs V1's 16-frame plan (see `VANTA_V2_PHASE1_CAPTURE_REPORT.md`). Not yet tested on a phone. |
| **V2 measurement engine** | **Gated (same flag)** | `lib/measurement/*` | Phase 2 deliverable. Deterministic per-rep, per-event and per-attempt measurements in display pixels on real timestamps, with units, confidence, uncertainty, calibration status and abstention reasons (`VANTA_V2_MEASUREMENT_REGISTRY.md`). One dedicated profile per challenge, keyed by challenge id. Computed after a V2 capture for diagnostics only: not stored, not used for scoring. |
| **V2 scoring** | **Gated (same flag)** | `lib/scoring-v2/*` | Phase 3 deliverable. Versioned, evidence-backed scoring profiles for every challenge and Arena game (`VANTA_V2_SCORING_REGISTRY.md`, sources in `VANTA_V2_EVIDENCE_INDEX.md`). Scoring version `vanta.scoring.v2.0`. Unavailable measurements are excluded, never failed; essential gaps withhold the grade; confidence is separate. Movements without published video criteria report measurements only. Computed after a V2 capture and logged for diagnostics only: not stored, and the grade the athlete sees still comes from V1. Adapters add an optional `v2` field to `TrainingGameScore` and build Arena drafts in their own comparable group. |
| **Vanta Vision (annotated coaching video)** | **Gated (same flag)** | `lib/vision/*`, `components/vision/*` | Phase 4 deliverable. Plays a stored rep video with toggleable overlays drawn only on observed pose samples (never interpolated; gaps, nearby samples and partly-out-of-frame bodies are drawn gray and labelled), joint angles, movement paths, phase/rep/event markers, deviations from the V2 score, calibrated speed where available, and coach notes. A readout per mode (Core, Just Lift, Apocalyptic, Athletic Trials, Perfect Rep, Flight, Launch, React, Beat Drop, Vanta Trials); React shows the game clock and no skeleton. Colours always come with a symbol and words; green is not a safety clearance and red is not an injury finding. Playback at 1×, ½× and ¼×, frame and pose-sample stepping, a phase timeline, an angle chart and side-by-side comparison. Annotated MP4 export at 1080×1350, 1080×1920 and 1920×1080, rendered on the device with WebCodecs and a built-in MP4 writer (`scripts/verify-vision-mp4.mjs` checks it against FFmpeg); no upload, no server rendering, no audio. Rebuilds measurement and score from the saved pose sidecar on open; nothing new is stored. Coach notes live in the page only. Not yet tested in a real browser or on a phone. |
| **Vanta Ghost (reference comparison)** | **Gated (same flag)** | `lib/ghost/*`, `components/vision/vanta-ghost-studio.tsx`, `lib/rep-analysis/ghost-candidates.ts` | Phase 5 deliverable. Draws a translucent reference skeleton over the athlete (opacity slider, overlay or side by side). References are only the athlete's own attempts: personal best (highest graded comparable attempt, not low confidence or awaiting review), previous attempt (the retried one, else the last earlier one), a coach pick (coach view, session only, not saved), a correction illustration (the athlete's own pose with the one change the assigned correction asks for, labelled as an illustration) and a rhythm ghost (the most on-beat rep with its bottom on each beat, when beat times are supplied). Benchmark is shown as unavailable: no licensed reference footage exists. React compares round timings from the game clock when an earlier attempt's rounds are supplied. The reference is fitted to the athlete's estimated segment lengths (90th percentile of projected lengths, approximate from one camera), keeping its joint directions, connectivity and mirroring for facing; unseen joints are left out. Attempts are lined up by rep start, bottom and finish or by discrete events (onset, take-off, landing, change of direction, stop); real time by default, phase-matched on request, with a table of the real, unstretched timings. The largest joint-angle difference of 10° or more per rep or phase is listed with its time, values and the linked criterion; it is called a correction only when the athlete missed and the reference met that criterion. Comparisons are set aside for a different camera view, uncertain events, no observed frame or a partly framed body. Rep start and finish line attempts up but aren't compared. The reference's identity, permission, pose model, measurement version, alignment and limitations are shown and the short form is drawn first in the readout of overlay exports. Nothing is stored server-side. Not yet tested in a real browser, on a phone or on real footage. |
| **Performance reports** | **Gated (same flag)** | `lib/reports/*`, `components/reports/*`, `app/app/report-actions.ts`, `scripts/verify-report-pdfs.mjs` | Phase 6 deliverable. Builds reports from the same records the app already reads (stored rep + pose sidecar recalculated with the versioned measurement and scoring profiles, saved Arena attempts, coach-roster state) and writes real PDFs on the device with a built-in PDF writer (no new dependency, no server rendering). Formats: one-page athlete report (default), coach breakdown, before and after, Athletic Trials benchmark, weekly progress (athlete, coach per athlete, team) and Arena attempt summary, each in a dark and a print theme. The one-page report always fits one page and always shows measurement limitations; anything trimmed is named on the page. Stills are taken from the video on the device with the Vision overlay; a still that can't be read is labelled, never invented. Every report shows its measurement, scoring, profile and report versions, review status ("automated; not reviewed by a coach" until a coach reviews), and says plainly when evidence is missing. No email addresses; the coach's note is left out unless the coach ticks it in. Drills come from a fixed library tied to the correction, with dose, marked coach-reviewable, and are left out when there's no correction. No medical or injury claims. Shown on the result page and coach rep review (with Ghost), athlete Progress (weekly), coach athlete detail (weekly), coach Insights (team weekly) and the Arena result screen. PDFs are downloaded or shared only when the user taps; nothing is uploaded, stored or published. The athlete weekly report uses the automated grade saved with each rep and says so. Not yet tested in a real browser, on a phone, or printed. |
| **Per-game results** | **Gated (same flag)** | `lib/game-results/*`, `lib/audio/*`, `components/game-results/*`, `scripts/verify-beats-mp4.mjs` | Built after the coverage check, from the founder-approved per-game plan. Each camera game shows the result its own rules decide on, the measurements those rules care about, and the proof: the annotated video, Vanta Ghost and the report, on the Arcade result screen, the Arena camera result screen and the Just Lift Arena result screen. Definitions for all 15 Arcade challenges, every Perfect Rep, Flight, Launch and Beat Drop option and the Just Lift objectives, versioned `vanta.game-results.v1.0`. Each result says whether it could settle a close contest today: counts and rhythm are the strongest evidence but still need labeled-clip validation; frame-timed values are estimates below 120 fps (240 fps for time in the air); angles and technique scores carry pose error; React is fair on the same phone only. Phone Flight and Launch are ranked in technique bands (Gold 85+, Silver 70+, Bronze 55+, a Vanta game rule), never on height or time. A value that wasn't measured is never shown as a number, and rhythm is never shown without a beat. Beat times are read on the device from the clip's own sound at the game's tempo and moved onto the video's clock with the file's edit lists (`scripts/verify-beats-mp4.mjs` checks this against FFmpeg-made AAC files), so the metronome must be audible on the recording; nothing is stored. Stored Arena clips now measure with the Arena option's profile rather than the drill id saved with the attempt. "Watch the deciding moments" seeks the video to the frames the result rests on. React shows each round beside the previous attempt. Rankings and personal bests still use the current score until V2 results are stored (a founder decision). Not yet tested in a real browser, on a phone or on real footage. |
| **Adaptive correction and proof of improvement** | **Gated (same flag)** | `lib/progression/*`, `components/progression/correction-loop-card.tsx` | Phase 7 deliverable. Picks the one correction to work on (the coach's assigned target first), explains it in plain words with a cue, the timestamps of each miss, the correction ghost and drills, then judges the retry on that same check against the previous comparable attempt. Attempts are comparable only with the same measurement and scoring profile, versions and camera view. A change smaller than the combined measurement uncertainty is shown as within uncertainty and not counted. Recommends retry, review, progress, rest or recapture with rules per mode (see `VANTA_V2_ARCHITECTURE.md`). Movement history (strengths, recurring deviations, cues, coach notes, drills, retry outcomes, benchmarks, evidence quality, priorities) is computed on demand and says it is not a diagnosis. The card shows inside Vanta Ghost Studio everywhere a stored camera attempt is opened. Coach target and decision picks are session only. Nothing stored; a proposed migration is in `docs/migrations-proposed/`. Acceptance results are in `VANTA_V2_ACCEPTANCE_REPORT.md`; rollout in `VANTA_V2_RELEASE_PLAN.md`. Not yet tested in a real browser, on a phone or on real footage. |
| Equipment tracking (bar/ball/dumbbell) | Unavailable | — | No validated detector in the repo. V2 records `not_tracked_no_validated_detector`; wrist position is never used as implement position. |
| Server-side pose / batch CV | Deferred | — | All pose extraction is client-side. |

## 2. Scoring providers

| Provider | Status | Where |
|----------|--------|-------|
| `production-hybrid-v1` (`vanta-rule-engine`) | Implemented | `modules/analysis-adapters/production-adapter.ts` → `assessJointMapCapture` → `extractMetricsFromFrames` → `scoreRep` |
| `insufficient-data-v1` | Implemented | `insufficient-data-result.ts` (score 0, review, never a fabricated score) |
| Manual review fallback | Implemented | `manual-review-fallback.ts` (returns the insufficient-data shape) |
| Mock/seeded engine | Demo only | `analysis-orchestrator.ts` when `NEXT_PUBLIC_DEMO_MODE=true` |
| Training-game score adapter | Gated with game mode | `lib/scoring/training-game-score-adapter.ts`, `mode-result-adapters.ts`, `training-game-result-mapper.ts` |
| Rhythm scoring / beat sync | Gated with game mode | `lib/game/rhythm-scoring.ts`, `beat-sync.ts` |
| React device-clock median | Gated with game mode | `lib/arena/react-game.ts` (`local_device_clock_median`) |

Phase 1 changed **no** scoring weights, thresholds, or formulas.

## 3. Core movement correction (V1 product)

| Movement | Scoring | V2 capture profile | Motion class / dense target (provisional) |
|----------|---------|--------------------|-------------------------------------------|
| First-step acceleration | Implemented, dedicated profile | `first-step-acceleration` | explosive / 60 Hz (capped at source fps) |
| Sprint mechanics | Implemented, dedicated profile | `sprint-mechanics` | explosive / 60 Hz |
| Basic jump takeoff | Implemented, dedicated profile | `basic-jump-takeoff` | explosive / 60 Hz |
| Landing mechanics | Implemented, dedicated profile | `landing-mechanics` | explosive / 60 Hz |

Result contract (score, confidence, leak, cue, next action, timestamp, coach override) is unchanged.

## 4. Training game modes (`src/lib/game/training-game-config.ts`) — Gated (`gameMode=false`)

All 15 challenges are scored through `movementIdForExerciseType()`. The V2 engine resolves capture needs from the **real exercise type** (`exercise:<type>` profile), never from the scoring proxy.

### Just Lift

| Challenge | Exercise type | Scoring profile used today | Status | V2 capture profile |
|-----------|---------------|----------------------------|--------|--------------------|
| Squat Tempo Control | `squat` | landing-mechanics | Proxy-based | `exercise:squat` (controlled) |
| Push-Up Rhythm Test | `push_up` | landing-mechanics | Proxy-based | `exercise:push_up` (controlled) |
| Lunge Flow Challenge | `lunge` | sprint-mechanics | Proxy-based | `exercise:lunge` (controlled) |
| Explosive Jump Timing | `jump` | basic-jump-takeoff | Dedicated movement profile (jump ≈ takeoff) | `exercise:jump` (explosive) |
| Athletic Warmup Combo | `custom_combo` | first-step-acceleration | Proxy-based | `exercise:custom_combo` (dynamic) |

### Apocalyptic Training (Rookie · Survivor · Monster)

| Challenge | Exercise type | Scoring profile used today | Status | V2 capture profile |
|-----------|---------------|----------------------------|--------|--------------------|
| Escape the Collapse | `sprint` | first-step-acceleration | Dedicated movement profile | `exercise:sprint` (explosive) |
| Supply Run | `carry` | landing-mechanics | Proxy-based | `exercise:carry` (dynamic) |
| Carry the Wounded | `loaded_carry` | landing-mechanics | Proxy-based | `exercise:loaded_carry` (dynamic) |
| Outrun the Horde | `agility` | sprint-mechanics | Proxy-based | `exercise:agility` (explosive) |
| Shelter Builder | `strength_endurance` | landing-mechanics | Proxy-based | `exercise:strength_endurance` (controlled) |

### Athletic Trials (game mode — distinct from Vanta Trials)

| Challenge | Exercise type | Scoring profile used today | Status | V2 capture profile |
|-----------|---------------|----------------------------|--------|--------------------|
| First Step Explosion | `sprint` | first-step-acceleration | Dedicated movement profile | `exercise:sprint` |
| Vertical Power Trial | `jump` | basic-jump-takeoff | Dedicated movement profile; jump height/power **Unavailable** (no validated method) | `exercise:jump` |
| Deceleration Control | `deceleration` | landing-mechanics | Proxy-based | `exercise:deceleration` (explosive) |
| Reactive Agility Test | `agility` | sprint-mechanics | Proxy-based; reaction time **Unavailable** without a verified stimulus timestamp | `exercise:agility` |
| Strength-Endurance Trial | `strength_endurance` | landing-mechanics | Proxy-based | `exercise:strength_endurance` |

**Proxy count (verified):** 11 of 15 challenges use a different movement's scoring profile. Replacing these is Phase 2/3 work.

## 5. Vanta Trials (structured correction loop)

| Piece | Status | Where | Notes |
|-------|--------|-------|-------|
| Trial definitions per movement | Implemented (copy/definitions) | `modules/trials/index.ts` | Four movement trials. |
| Retry from result/compare | Implemented | `compare-screen.tsx` (`/app/grade?retryOf=`), `result-screen.tsx` | Core retry loop works without game mode. |
| `/app/trials` route | Gated | `app/app/trials/page.tsx` | Redirects to `/app` when game mode is off, to `/app/game-modes` when on. |
| Coach-assigned correction target + proof of improvement | Gated (V2 flag) | `lib/progression/*`, `components/progression/correction-loop-card.tsx` | The coach-assigned target is the primary criterion; the retry is judged on it with measurement uncertainty. The assignment lasts for the session only until storage is approved. |

## 6. Vanta Arena (`src/lib/arena/game-pack.ts`) — Gated (`gameMode=false`), all six `availability: "live"`

| Game | Scoring model | Measurement class today | Status | V2 relevance |
|------|---------------|-------------------------|--------|--------------|
| Just Lift | `just-lift-rhythm-and-scoreRep-proxy` | camera_estimated | Gated; technique Proxy-based for squat/push-up/lunge | Exercise capture profiles |
| Perfect Rep | `scoreRep` (canonical movement score) | camera_estimated | Gated; squat option Proxy-based | Movement/exercise capture profiles |
| Flight | `scoreRep` (takeoff or landing) | camera_estimated; force plate / jump mat adapters declared | Gated; jump height **Unavailable** on phone | Explosive profiles |
| Launch | `scoreRep` (first-step or sprint) | camera_estimated; timing gate adapter declared | Gated; official time **Unavailable** on phone | Explosive profiles |
| React | `local_device_clock_median` | local_device | Gated | **Not camera-based.** `arena:react` profile is `cameraBased: false`; V2 never times React from video. |
| Beat Drop | `just-lift-rhythm-and-scoreRep-proxy` (rhythm field) | camera_estimated | Gated; push-up/lunge technique Proxy-based | Exercise capture profiles; beat alignment is Phase 2 |

Competition infrastructure present and gated: challenges, matches, rooms, crews, events, rankings, seasons (`/app/arena/*`, `lib/arena/*`). Phone pose never promotes to `camera_verified` (`measurement-class.ts`). V2 Phase 1 does not touch Arena measurement classes, validity rules or comparable keys.

## 7. Metronome & Music Bank

| Piece | Status | Where |
|-------|--------|-------|
| Metronome page | Gated | `/app/metronome` (redirects when game mode is off) |
| Capture metronome / audio engine | Implemented utility, used by gated flows | `lib/capture/capture-metronome.ts`, `capture-audio-engine.ts` |
| Music Bank / Spotify / SoundCloud / uploads | Gated / optional | `lib/music/*`, `lib/spotify`, `lib/soundcloud` |
| Beat ↔ movement synchronization | Partial | `lib/game/beat-sync.ts`; V2 Phase 1 provides decoded-frame timestamps needed for later alignment. |

## 8. Coach OS

| Piece | Status | Where |
|-------|--------|-------|
| Roster | Implemented | `/coach/athletes`, `/coach/athletes/[athleteId]` |
| Review queue + override | Implemented | `/coach/review`, `/coach/review/[repId]` |
| Insights / trends | Implemented | `/coach/insights` |
| Assignments of correction targets | Gated (V2 flag), session only | correction card in coach rep review; stored assignments need the proposed migration |

## 9. Progress, history, comparisons, Athlete Houze

| Piece | Status | Where |
|-------|--------|-------|
| Result + breakdown | Implemented | `/app/result/[repId]`, `/app/result/[repId]/breakdown` |
| Compare | Implemented | `/app/compare/[repId]` |
| History / progress / session | Implemented | `/app/history`, `/app/progress`, `/app/session/[sessionId]` |
| Athlete Houze reporter | Implemented, **canary scope only** | `lib/athlete-houze-reporter.ts` (`mode: "canary"`, HMAC); pairing work is on open PRs #19/#24, not on `main`. V2 does not broaden delivery. |

---

## V2 Phase 1 coverage summary

| Area | Phase 1 change |
|------|----------------|
| Capture engine | New `lib/motion-capture/*`, gated by `NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE` (default off; ignored when `VERCEL_ENV=production`). |
| Capture routes | One integration point in `grade-clip-screen.tsx`; flag off = byte-for-byte V1 behaviour. |
| Scoring | Unchanged. Under the flag, scoring receives more (and correctly timestamped) frames; resulting scores are **not validated** and must not be compared with V1 results. |
| Production resources | None touched: no migrations, storage buckets, env, or deploys. |

## Open items found during reconciliation

1. `docs/VANTA_ANALYSIS_PIPELINE.md` says "≤ ~6 fps, max 72 frames"; code caps at 28 samples. Fix in docs when V2 is promoted.
2. Open PR #21 edits `extract-client-pose-frames.ts` (`willReadFrequently: true`); V2 already uses a CPU-readback canvas and does not touch that file.
3. Open PR #25 / `release/vanta-clerk-clean-slate` edit `grade-clip-screen.tsx`; the V2 diff there is a small, isolated call-site swap.
4. Release candidates on the remote (`release/vanta-v1`, `release/vanta-clerk-clean-slate`, `security/production-role-lock-rc-20261103`) are untouched by this branch.
5. Half-in-frame frames: when the athlete is partly outside the shot, the model still returns a whole skeleton with misplaced limbs (measured: 47 of 183 tracked frames on the sled clip). V2 now marks these frames partial and leaves them out of measurement, including skeletons that stay inside the picture but collapse to under half the athlete's usual size; V1 still uses them.
6. V1 angles are computed on normalized x/y without aspect correction, so a true 45° lean reads as about 61° on a 9:16 portrait clip. V2 measurement and V2 scoring work in display pixels, and a test checks that the same squat scores the same on a portrait and a landscape clip. V1 scoring is left unchanged so existing V1 scores and rankings stay comparable; V2 results sit in their own scoring version.
7. Persisting V2 measurement records needs a new stored object (table or sidecar field). Not done; needs a founder decision. A proposed, unapplied migration is in `docs/migrations-proposed/`.
8. Accuracy against an independently labeled corpus and real-device testing are not done; see `VANTA_V2_ACCEPTANCE_REPORT.md`.
