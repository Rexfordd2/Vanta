# Vanta V2 architecture

> Branch `feat/vanta-v2-motion-capture-engine`. Everything described here is behind
> `NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE` (default off, forced off when `VERCEL_ENV=production`).
> V1 behaviour, scores and rankings are unchanged with the flag off.

## One shared pipeline

```
Video ─► 01 Motion capture ─► 02 Measurement ─► 03 Scoring ─► 04 Vision ─► 05 Ghost ─► 06 Reports
                                                     │
                                                     └─► 07 Correction & progression (retry · compare · validate · advance)
```

Every mode (Core, Just Lift, Apocalyptic, Athletic Trials, Vanta Trials, Arena, rhythm utilities,
Coach OS) runs the same seven engines. Modes differ only in which profile is chosen and which
rules read the result.

| Stage | Module | Input → output | Version string |
|---|---|---|---|
| 01 Motion capture | `src/lib/motion-capture/*` | Uploaded video → timestamped landmark frames with visibility, coverage and a missing-frame ledger | capture schema in `types.ts` |
| 02 Measurement | `src/lib/measurement/*` | Capture session + profile → `MeasurementRecord` (per rep, event and attempt; units, confidence, ± uncertainty, calibration status, abstentions) | `MEASUREMENT_SCHEMA_VERSION`, `MEASUREMENT_ENGINE_VERSION`, profile `version` |
| 03 Scoring | `src/lib/scoring-v2/*` | Measurement record → `V2ScoreResult` (criteria, objectives, benchmarks, confidence, coaching) | `vanta.scoring.v2.0`, profile `2.0.0` |
| 04 Vision | `src/lib/vision/*`, `src/components/vision/*` | Stored rep video + pose sidecar → overlays, HUD per mode, MP4 export | rebuilds 02 and 03 on open |
| 05 Ghost | `src/lib/ghost/*` | Athlete attempt + own reference attempt → aligned skeleton, deviations, correction illustration | provenance line per session |
| 06 Reports | `src/lib/reports/*` | Stored assessments → report model → PDF bytes on the device | `vanta.report.v1.0` |
| Per-game results | `src/lib/game-results/*`, `src/lib/audio/*` | Record + score (+ beats read from the clip's sound) → the result each game's rules decide on | `vanta.game-results.v1.0` |
| 07 Correction & progression | `src/lib/progression/*`, `src/components/progression/*` | Current and earlier attempts → correction plan, verdict with uncertainty, next step per mode, movement history | `vanta.progression.v1.0`, `vanta.movement-history.v1.0` |

## Profiles are the contract

- A **measurement profile** (`src/lib/measurement/profiles.ts`) says which view, landmarks, sample
  rate, segmentation, metrics and abstention rules a movement needs. There is one per canonical
  movement, one per training-game challenge, and Arena options map onto them
  (`ARENA_PROFILE_MAP`). React has a non-camera profile; video never times React.
- A **scoring profile** (`src/lib/scoring-v2/profiles.ts`) with the same id says which criteria are
  graded, on what evidence, with what tolerance and confidence bar, and which are only reported.
- `resolveMeasurementProfile` picks the profile: challenge id first, then Arena game and option,
  then the V1 movement id. `storedVisionProfile` does the same for stored attempts so an Arena
  clip is measured with its option's profile.
- The V1 proxy map (`src/lib/game/challenge-movement-map.ts`) is unchanged, so historical V1
  results keep their meaning.

## Phase 7: correction, retry and proof

`src/lib/progression/` is pure and stores nothing.

- `compare.ts`
  - `checkComparable(before, after)`: two attempts are comparable only with the same measurement
    profile and version, engine and schema version, scoring profile and version, and camera view.
    Different frame rates, a large out-of-view share or different calibration are cautions.
  - `judgeCorrection(before, after, criterionId)`: the change toward the target, and the
    uncertainty of that change. For threshold rules each reading's uncertainty is the larger of the
    criterion's pose tolerance and the metric's own ± resolution, and the difference carries
    `sqrt(u_before² + u_after²)`. For share-of-reps rules the resolution is one rep (two when a
    value sat inside the error band). Outcomes: `achieved`, `held`, `improved`,
    `within_uncertainty`, `regressed`, `not_comparable`, `not_measured`. A met/not-met flip that
    is inside the uncertainty is reported as `within_uncertainty`, never as progress.
  - `qualityRegressions`: other technique checks that got worse beyond their uncertainty.
  - `compareBenchmarks`: Athletic Trials benchmarks, only measured (not estimated) values with a
    known direction and a known uncertainty.
- `loop.ts`
  - `planCorrection(current, { assignedCriterionId, coachCue })`: steps 1 to 6. A coach-assigned
    target wins (Vanta Trials), else the scorer's primary correction. It gives the plain-language
    explanation, the cue, the timestamps of each measured miss (for seeking the video), drills from
    the fixed library (marked coach-reviewable) and the retry instruction.
  - `runCorrectionLoop(input)`: steps 7 to 10. It judges the retry on the check the athlete was
    asked to fix (the earlier attempt's correction, unless a coach set a target) and recommends
    `retry`, `review`, `progress`, `rest` or `recapture` by mode:
    - **Just Lift:** progress only while technique checks hold; objective progress with a worse
      technique check isn't counted.
    - **Apocalyptic:** mission progress isn't counted while movement quality is lower; three
      attempts in a session each more than 5 points lower than the last means rest.
    - **Athletic Trials:** retest on the same protocol; benchmarks compared only when comparable.
    - **Arena:** practice comparisons never change a ranked result.
    - **Vanta Trials:** the coach-assigned target is the criterion; a slipped check goes to review.
    - **Rhythm:** practise 10 BPM slower under 60% of reps on the beat, 5 BPM faster at 85% or more
      once the correction holds (40 to 200 BPM).
    - **Coach:** always review; a coach's decision replaces the recommendation and is labelled as
      the coach's.
    - In every mode: withheld or unmeasurable attempts go to recapture, low-confidence results to
      coach review, and three retries in a row within the uncertainty to review.
- `history.ts`: `buildMovementHistory` groups attempts by scoring profile, version and view and
  lists assessment history, strengths (met clearly on at least 60% of at least two measured
  attempts), recurring deviations (missed on at least two and at least half of measured
  attempts), cues given, coach notes, drills, retry outcomes, best measured benchmarks, evidence
  quality and current priorities. It carries the line that these are video observations, not a
  diagnosis. It is computed each time; storing it waits on a founder decision.

The **correction card** (`src/components/progression/correction-loop-card.tsx`) sits in Vanta Ghost
Studio, so it appears everywhere a stored camera attempt is opened under the flag: the result
page, coach rep review, and every Arcade and Arena camera result. It loads the previous comparable
attempt, shows the correction with seek buttons, offers the correction ghost and drills, shows the
verdict with its uncertainty and the next step. A coach can pick the target and record a decision
for that session only; neither is saved.

## Data, storage and boundaries

- **Nothing new is stored.** All V2 records, scores, ghosts, reports, game results, verdicts and
  history are rebuilt on the device from data V1 already stores (the rep video and its pose
  sidecar). Read actions are owner-scoped and read-only (`src/app/app/report-actions.ts`,
  `listAthleteGhostCandidatesAction`, `getAthleteRepVisionAction`).
- A proposed, unapplied migration for storing V2 results and movement history is in
  `docs/migrations-proposed/`. It is outside `supabase/migrations` on purpose so nothing applies it.
- **Arena integrity** is untouched: measurement classes, validity rules and comparable keys stay
  as they were; V2 drafts carry their scoring and rules versions; phone pose is never
  `camera_verified`; nothing is prize-eligible.
- **No new dependencies.** PDF and MP4 writers are built in; beat detection uses the browser's
  `OfflineAudioContext`.
- **Athlete Houze** delivery scope is unchanged (canary only).

## Tests and checks

| Check | Command |
|---|---|
| Unit and component tests, including the V2 acceptance suite | `npx vitest run` |
| V2 acceptance suite only | `npx vitest run src/tests/v2-acceptance` |
| Annotated MP4 export against FFmpeg | `node scripts/verify-vision-mp4.mjs` |
| PDF reports | `node scripts/verify-report-pdfs.mjs` |
| Beat times on the video clock | `node scripts/verify-beats-mp4.mjs` |
| Sampling-rate study (synthetic) | `npx vite-node --config vitest.config.mts scripts/v2-sampling-study.ts` |
| Real-model capture benchmark | private bench repository, GitHub Actions (see the Phase 1 capture report) |
