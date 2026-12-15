# Vanta V2 acceptance report

> Branch `feat/vanta-v2-motion-capture-engine`, Phase 7. Written 2026-12-14.
> Every criterion is marked **PASS**, **FAIL**, **BLOCKED** or **NOT TESTED**.
> PASS means an automated check on this branch passed. It does not mean the measurement is
> accurate on real athletes: that needs the labeled corpus and device tests below, which are
> BLOCKED or NOT TESTED. A good-looking demonstration is not evidence of accuracy or readiness.

## Summary

| Area | PASS | FAIL | BLOCKED | NOT TESTED |
|---|---|---|---|---|
| Profiles, scoring contracts and mode wiring (AC-01 to AC-14) | 14 | 0 | 0 | 0 |
| Correction, retry, history, coach workflow (AC-15 to AC-18) | 4 | 0 | 0 | 0 |
| Exports (AC-19, plus MP4 and beat checks) | 3 | 0 | 0 | 1 |
| Release boundaries (AC-20 to AC-25, plus existing suites) | 7 | 0 | 0 | 0 |
| V1 against V2 accuracy on a labeled corpus | 0 | 0 | 9 | 0 |
| Real devices and performance | 1 | 0 | 2 | 4 |
| Security and privacy | 3 | 0 | 0 | 1 |

**Recommendation: keep V2 behind the flag. Not ready for production.** The engineering is
complete and every automated check passes, but accuracy on real athletes hasn't been shown,
and nothing has been tested on a real iPhone or Android phone.

## Test totals

| Run | Files | Tests | Passed | Failed |
|---|---|---|---|---|
| `main` baseline at branch creation | 172 | 1,781 | 1,781 | 0 |
| This branch, full `npx vitest run` | 175 | 1,834 | 1,834 | 0 |
| V2 acceptance suite only (`src/tests/v2-acceptance`) | 1 | 25 | 25 | 0 |
| Progression tests (`src/tests/progression`) | 2 | 28 | 28 | 0 |

`tsc --noEmit` and `npm run lint` pass (12 warnings, all in files this branch doesn't touch).

## 1. Automated acceptance suite (`src/tests/v2-acceptance/acceptance.test.ts`)

| ID | Criterion | Result |
|---|---|---|
| AC-01 | The four canonical movements (First-Step Acceleration, Sprint Mechanics, Basic Jump Takeoff, Landing Mechanics) each resolve to their own V2 profile, not a proxy | PASS |
| AC-02 | Every canonical profile lists only registered metrics and a supported camera view | PASS |
| AC-03 | Every scoring criterion reads a metric its measurement profile produces | PASS |
| AC-04 | Exactly 15 challenges, each with its own dedicated profile | PASS |
| AC-05 | Each challenge is scored under its own mode's scoring contract | PASS |
| AC-06 | Each challenge has a per-game result whose headline is a produced metric or score objective | PASS |
| AC-07 | The V1 challenge-to-movement map is unchanged, so historical V1 results keep their meaning | PASS |
| AC-08 | Every challenge measures and scores end to end, and abstains instead of inventing values on an empty clip | PASS |
| AC-09 | The Arena pack has its six games and every camera option resolves to a dedicated V2 profile | PASS |
| AC-10 | Flight and Launch rank only on connected hardware; camera technique is shown, never ranked | PASS |
| AC-11 | Beat Drop ranks rhythm only; Perfect Rep ranks only a graded score that isn't waiting on review | PASS |
| AC-12 | React keeps its device-clock draft unchanged; video never times React | PASS |
| AC-13 | No result is prize-eligible; V2 drafts carry their scoring and rules versions | PASS |
| AC-14 | Every camera Arena game has a per-game result definition | PASS |
| AC-15 | A deeper retry of a synthetic squat is validated as achieved; a near-identical retry isn't claimed as improvement | PASS |
| AC-16 | Captures from different camera views are never compared | PASS |
| AC-17 | Movement history is computed, versioned and says it isn't a diagnosis | PASS |
| AC-18 | Coach workflow: low-confidence results go to review; a coach's decision is labelled as the coach's | PASS |
| AC-19 | One-page, before-and-after and coach reports render real PDFs; coach notes appear only when the coach opts in | PASS |
| AC-20 | The V2 flag is forced off on a production deployment and off by default elsewhere | PASS |
| AC-21 | V2 engines (capture, measurement, scoring, vision, ghost, reports, game results, progression, audio) contain no database or storage writes | PASS |
| AC-22 | V2 read actions are owner-scoped and read-only | PASS |
| AC-23 | Every V2 surface on a result screen is behind the V2 flag | PASS |
| AC-24 | No seeded or mocked analysis: V2 engines import no fixtures or demo data | PASS |
| AC-25 | Every measurement profile has a matching scoring profile | PASS |

## 2. Phase 7 behaviour (`src/tests/progression`)

| Criterion | Result | Evidence |
|---|---|---|
| Picks the single highest-priority correction, or the coach's assigned target when one is set | PASS | `planCorrection` tests |
| Plain coaching language, cue, drill (marked coach-reviewable) and retry instruction | PASS | `planCorrection` tests, correction card test |
| Timestamps of each measured miss, with seek buttons to the video | PASS | correction card test (`correction-moment`) |
| Correction ghost offered where the attempt allows one | PASS | correction card test |
| Same measurement compared only across comparable attempts (profile, version, engine, scoring, view) | PASS | `checkComparable` tests |
| Change within known measurement uncertainty is reported as "within uncertainty" and not counted | PASS | `judgeCorrection` tests, AC-15 |
| Evidence and uncertainty recorded on every verdict (before, after, change, ± uncertainty, cautions) | PASS | `judgeCorrection` tests |
| Recommendation of retry, review, progress, rest or recapture | PASS | `runCorrectionLoop` tests |
| Just Lift: objective progress with a worse technique check isn't counted | PASS | mode test |
| Apocalyptic: deteriorating quality across a session leads to rest, never a reward | PASS | mode test |
| Athletic Trials: benchmarks compared only when measured (not estimated) and comparable | PASS | `compareBenchmarks` tests (240 Hz and 30 Hz cases) |
| Arena: practice comparisons never change a ranked result | PASS | mode test, AC-10 to AC-13 |
| Vanta Trials: the coach-assigned target is primary | PASS | mode test |
| Rhythm: practice tempo moves 10 BPM slower or 5 BPM faster within 40 to 200 BPM | PASS | mode test |
| Coach OS: review by default, override labelled as the coach's | PASS | mode test, AC-18 |
| Versioned movement history (assessments, strengths, recurring deviations, cues, coach notes, drills, retry outcomes, benchmarks, evidence quality, priorities) | PASS | `buildMovementHistory` tests |
| Coach assignments and decisions saved between sessions | NOT TESTED | Session only by design; storing them is a founder decision (proposed migration) |

## 3. V1 against V2 accuracy

The plan asks for a frozen, independently labeled, consented corpus. None exists yet. How to build it is in `VANTA_V2_LABELED_CORPUS_PLAN.md`. The only real
footage measured so far is one founder clip (a sled push), which has no independent labels.

| Measure | V1 | V2 | Result |
|---|---|---|---|
| Landmark error against labels | — | — | BLOCKED: no labeled corpus |
| Joint-angle error against labels | — | — | BLOCKED: no labeled corpus |
| Event timing error | — | — | BLOCKED: no labeled corpus |
| Rep count accuracy | — | — | BLOCKED: no labeled corpus |
| Calibration accuracy | — | — | BLOCKED: no labeled corpus, no reference object footage |
| Velocity accuracy | — | — | BLOCKED: no timing-gate or radar reference |
| Repeatability (same athlete, repeated takes) | — | — | BLOCKED: no repeated-take set |
| Capture reliability on real footage | 0 frames (`extraction_timeout`) on the sled clip | 193 of 229 frames processed, 183 with a pose, coverage 0.95, 25.3 Hz, largest gap 133 ms | BLOCKED as a general claim: one clip, real model, CI runner with no GPU |
| Export accuracy on real footage | — | — | BLOCKED: exports are checked against FFmpeg on synthetic video only |

### What could be measured instead

**Sampling-rate study** (`scripts/v2-sampling-study.ts`): the V2 measurement and scoring engines run
on synthetic squats with known depth (three reps, eight depth cases), sampled the way V1 samples
(16 frames per clip, at most 28) and at fixed rates.

| Sampling | Reps found (truth 3) | Mean depth error | Depth verdict matches truth | Time to measure and score |
|---|---|---|---|---|
| 16 frames per clip (V1 plan) | 0 | abstained (too few frames) | n/a | 0.6 ms |
| 28 frames per clip (V1 maximum) | 0 | abstained (too few frames) | n/a | 0.4 ms |
| 15 Hz | 3 | 0.00° | 8 of 8 | 3.1 ms |
| 30 Hz | 3 | 0.00° | 8 of 8 | 3.0 ms |
| 60 Hz | 3 | 0.00° | 8 of 8 | 5.1 ms |

Limits: the poses are synthetic and noise-free with held bottoms, so this is an easy case; it shows
that V1's sampling plan gives the V2 engine too few frames to segment reps, not that V2 is accurate
on people. It runs V2's engine, not V1's own analyser.

**Real-model capture on one clip** (from `VANTA_V2_PHASE1_CAPTURE_REPORT.md`, private bench
repository, GitHub Actions runner without a GPU):

| Measure | V1 | V2 |
|---|---|---|
| Frames with a pose | 0 (`extraction_timeout`) | 183 of 229 |
| Model start-up | 4.7 s | 6.1 s |
| Inference per frame, p50 / p95 | — | 1,823 / 2,518 ms (software GPU) |
| Heap before → after | 2.4 → 10.7 MB | 2.4 → 13.2 MB |
| Pose sidecar size | — | 727 KB |
| Half-in-frame frames set aside | used | 47 set aside |

**Real-model capture on a squat clip (2026-12-15)**: a founder clip, side view, about 20.6 s of
bodyweight squats, 30 fps, 617 frames (private bench repository, results
`20261215T201236Z-323df54-gpu-untimed`, mid tier, untimed CPU run). No independent labels; the rep
count below was checked only against one still per second.

| Measure | V1 | V2 |
|---|---|---|
| Frames with a pose | 16 (0.8 Hz) | 314 of 314 sampled (15.3 Hz, dense windows 20.4 Hz) |
| Mean tracking confidence | — | 0.80 |
| Region coverage | — | head, shoulders, torso, hips 1.00; ankles 0.48; heels and toes 0.64; knees 0.16; elbows 0.03 |
| Inference per frame, p50 / p95 | — | 1,030 / 1,082 ms (CPU) |
| Reps found (squat tempo profile) | — | 3 (stills show 3) |
| Lowering / bottom pause / rising, mean | — | 1.34 s / 0.57 s / 0.86 s |
| Thigh angle from level at the bottom | — | 2.8°, 4.4°, 9.9° |

Seen on the overlay frames: the ankle and foot points sit on the lower shin, above the feet, in
all three frames (loose trousers hide the ankles). Knee angles on this clip are therefore not
trusted. Reps 2 and 3 started from a part-bent position after a slow lead-in, so their
`top_joint_angle_deg` (113°, 108°) and range of motion (39°, 32°) are measured from that position,
not from standing; rep 1 started from standing (169°, 105°).

## 4. Devices and performance

The test list is in `VANTA_V2_DEVICE_TEST_PLAN.md`.

| Criterion | Result | Notes |
|---|---|---|
| Real iOS Safari | NOT TESTED | No device access from this environment. Emulation alone doesn't establish camera reliability. |
| Real Android Chrome | NOT TESTED | Same. |
| Latency on a phone | NOT TESTED | Only CI-runner numbers exist (above), which overstate phone inference time with no GPU. |
| Memory on a phone | NOT TESTED | CI heap numbers only. |
| Browser rendering of Vision, Ghost and the correction card | BLOCKED | No browser can be installed in this environment; component tests run in jsdom. |
| MP4 export plays on phones | BLOCKED | Container checked against FFmpeg; not played on a device. |
| Cost per assessment | PASS | All V2 work runs on the device; no new server compute, storage or paid service. |

## 5. Exports

| Criterion | Result | Evidence |
|---|---|---|
| PDF reports parse and have the expected pages | PASS | `node scripts/verify-report-pdfs.mjs` |
| Annotated MP4 decodes with FFmpeg at all three sizes | PASS | `node scripts/verify-vision-mp4.mjs` |
| Beat times land on the video clock through edit lists | PASS | `node scripts/verify-beats-mp4.mjs` |
| PDFs printed on paper | NOT TESTED | |

## 6. Release boundaries, security and privacy

| Criterion | Result | Evidence |
|---|---|---|
| Upload-first and live-camera defaults preserved | PASS | `grade-clip-screen` tests; live camera flag unchanged |
| Game and Arena surfaces stay inside their auth and flag checks | PASS | AC-23; existing route tests |
| Production Studio, billing and competition eligibility unchanged | PASS | No diff to billing, Studio or Arena eligibility code; AC-10 to AC-13 |
| No seeded or mocked analysis in production | PASS | AC-24; demo engine still needs `NEXT_PUBLIC_DEMO_MODE` |
| Auth, ownership, consent, retention, private storage and coach authority preserved | PASS | AC-21, AC-22; no diff to `supabase/`, `src/lib/supabase`, storage or RLS |
| No migration applied; proposed migration is additive with a rollback | PASS | `docs/migrations-proposed/`; outside `supabase/migrations` |
| Athlete Houze delivery scope unchanged | PASS | No diff to `src/lib/athlete-houze-reporter.ts` |
| Security review of the proposed migration's row level security against a live database | NOT TESTED | Needs a staging database; not applied anywhere |

## Measured regressions

None found in automated tests. Two known costs from the one real clip: V2 takes about 1.4 s longer
to start the model, and uses about 2.5 MB more heap. Both need phone measurements before release.

## Unavailable by design

- Jump height and sprint time from a phone camera (Flight, Launch): ranked on hardware only.
- Equipment tracking (bar, ball, dumbbell): no validated detector.
- Benchmark Ghost: no licensed reference footage.
- Medical or injury findings: never made.
