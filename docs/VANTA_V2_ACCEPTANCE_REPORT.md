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
| This branch, full `npx vitest run` | 177 | 1,851 | 1,851 | 0 |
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

**Real-model capture on two squat clips (2026-12-15)**: founder clips, side view, bodyweight
squats, 30 fps (private bench repository). Clip A: 20.6 s, 617 frames, loose trousers. Clip B:
32.0 s, 961 frames, shorts, with camera setup at the start and a walk up to the camera at the end.
No independent labels; true rep counts are from one still per second (A: 3, B: 2). Untimed CPU
runs on the mid tier.

| Measure | Clip A | Clip B |
|---|---|---|
| V1 frames with a pose | 16 (0.8 Hz) | 0 (`extraction_timeout`) |
| V2 frames with a pose | 339 (16.5 Hz) | 264 (8.6 Hz) |
| Mean tracking confidence | 0.80 | 0.77 |
| Reps, engine 2.1.0 (before the fix) | 3, each slow rep cut short | 4 (two false, two cut short) |
| Reps, engine 2.1.1 and 2.1.2 | 3 | 2 |
| Knee range of motion per rep, 2.1.2 | 95°, 95°, 79° | 81°, 87° |
| Thigh angle from level at the bottom, 2.1.2 | 7.6°, 4.2°, 5.3° | 8.1°, −11.7° |
| Clip B first lowering / last rising | — | 13.0 s / 2.2 s in 2.1.1; 5.5 s / 0.8 s in 2.1.2 |

Fixed in 2.1.1 (`fae7e85`): the capture plan samples slow stretches at its coarse rate (5 Hz) and
fast ones at its dense rate (15 Hz). The measurement engine had treated each coarse step as a
dropped frame, so a slow lowering was cut at the next dense window: reps began part-way down, with
lowering times and ranges far too small, and leftover fragments at the clip edges became false reps.
Gaps are now judged against the interval the plan used there
(`src/tests/measurement/measurement-planned-sampling.test.ts`).

Fixed in 2.1.2: on clip B the first lowering (13.0 s) and the last rising (2.2 s) had stretched
into the phone setup and the walk to the camera, because the rep's top was taken from those
moments. A rep now starts and ends at the still standing next to it: the hip holding its height
for 0.5 s within 10% of the travel, in the upper half of the travel, with the knee within 20° of
its straightest. Checked offline on the saved sessions of both clips
(`scripts/v2-capture-benchmark/remeasure.ts`): clip B now reads 5.5 s and 0.8 s, which match one
still per second, and clip A is unchanged. Without the knee check, a moment's hold part-way down
clip A's slow lowerings was taken for the standing. A deliberate pause in the upper half of a rep
would still be read as standing. An earlier rule based on the torso's size in the picture was
tried and removed: an ordinary squat shrinks the shoulder-to-hip length by about a third, so it
threw out every real rep.

Still open:
- On clip A the ankle and foot points sit on the lower shin in the overlay frames (loose trousers).
- Region coverage counts a region only when both sides are visible, so in a side view the far
  knee and elbow keep knee and elbow coverage low (0.16 on both clips). It is not a tracking failure.

### More movement patterns on the founder's own clips (December 16)

Seven more phone clips, run on the real pose model in GitHub Actions (mid tier, untimed). True
counts are from stills taken from each clip, not from independent labels.

| Clip | View | True count | Before | Now (engine 2.1.4 or later) |
|---|---|---|---|---|
| Push-ups | side | 7 | 2 false reps of 0.2 s (2.1.2) | 7; first rep's top-dependent numbers withheld (began mid-lowering) |
| Push-ups | front | 12 | not measured | 12 in engine 2.1.5; timing only (see below) |
| Jumping lunges with holds | side | 4 switch jumps | 4 | 4, unchanged |
| Countermovement jumps | side, low tilted camera | 2 | 0 (2.1.2) | 2; flight 0.63 s and 0.60 s |
| Countermovement jump | front | 1 | 1 | 1; flight 0.50 s |
| Sprint start | side, camera following | 1 start | not measured | start at 4.65 s in engine 2.1.6, matching stills (between 4.5 and 4.7 s); first step not measured (see below) |

Fixed in 2.1.3 (`05fd39c`), push-ups: the feet were out of the picture on 87 of 144 frames, and
30 of the remaining frames were skeletons turned round (head at the hips). A repetition count now
uses frames that are cut off only at body parts it doesn't need, drops frames whose trunk points
more than 120° away from the clip's usual direction (side views only), joins holes of up to 300 ms
inside a rep, and withholds numbers that depend on a rep's start or end when that start or end
wasn't seen (`src/tests/measurement/measurement-pushup-framing.test.ts`).

Fixed in 2.1.4, jumps: with a low, tilted camera the standing feet sat about 0.07 body lengths
higher in the picture after the first jump than before it, more than the 0.04 lift that marks
flight, so the clip-wide standing level read most of the clip as flight. The standing level is now
taken from the ±0.75 s around each frame; a flight's edges move out only while the feet are still
coming down; and the two halves of one flight split by a hole of up to 300 ms (the head leaving
the picture at the top) are joined. Also fixed: a 24 fps clip read as 23.99 Hz and failed a 24 Hz
floor; rate floors now allow 2% for timestamp rounding.

Added in 2.1.5, push-ups from the front: counted from the shoulder height with a three-frame
median first. Near the bottom of each push-up, with the head in front of the chest, the model
often put both shoulders on nearly one point and the height jumped by a third of the rep for a
frame; without the median those frames split reps (14 counted for 12). From the front the plank is
foreshortened, so distances and speeds are withheld, and so are joint angles and the body line;
lowering, bottom and rising times, the count and ratios between reps are reported
(`src/tests/measurement/measurement-pushup-framing.test.ts`).

Still open:
- Sprint start (side, camera following): since 2.1.6 the start is found at 4.65 s, which matches
  the stills. The athlete fills about 170 px of a 1280 px picture and the camera follows him after
  the start, so the 0.5 s hip distance (0.27 body lengths) is shortened by the panning and
  shouldn't be trusted; nothing detects a moving camera yet. Contact-based numbers also need 25 Hz,
  and the clip is 24 fps. A still camera, side on, with the athlete filling at least half the
  picture, is needed.
- Jumping lunges are planned at the controlled rate (5 and 15 Hz, 8.9 Hz on this clip); a jump
  lunge option planned at the explosive rate would time the switches better.
- The push-up body-line angle uses frames whose ankles sit at the picture edge.
- The V1 extractor timed out on both 1080×1920 HEVC push-up clips.

### Block starts on a track (December 17)

Five more clips: four block starts on a track filmed from a still phone near lane 1, ahead of the
line and looking back at about 45° (2 to 4 runners each, the nearest runner in the inside lane),
and one edited compilation. Run on the real pose model in GitHub Actions (mid tier, untimed). Start
times below are from stills at 10 frames a second, not from independent labels.

| Clip | Start in the stills | Before (2.1.5) | Now (2.1.6) |
|---|---|---|---|
| IMG_2288, 3 runners | between 2.7 and 2.8 s | not measured: "no 0.3 s still start" | start at 2.72 s |
| IMG_2289, 3 runners | between 3.4 and 3.6 s | not measured: "no 0.3 s still start" | start at 3.42 s |
| IMG_2290, 3 runners, far | about 7.0 to 7.25 s | not measured: "already moving" | not measured: tracking switches between runners |
| IMG_2291, 2 runners | not checked in stills | not measured: "already moving" | not measured: tracking switches between runners |
| Compilation | edited, several cuts | not measured: 15 Hz below 24 Hz | not measured, unchanged |

Fixed in 2.1.6, movement onset: the onset needed the first 0.3 s of the clip to be still, then
took the first move of 0.05 body lengths. On these clips the sampling plan takes 6 frames a second
until it sees motion, so the first 0.3 s held two frames; the hip wobbles by more than 0.05 body
lengths while a runner holds still; the rise from "on your marks" to "set" is a move; and the model
jumped to another runner for one or two frames. The onset now looks for a still hold anywhere in
the clip (0.3 s, widened to three frames where sampling is coarse, with a still band set from the
hold's own wobble), a move of at least 0.15 body lengths that reaches 0.5 within a second and
doesn't come back, and measures from the latest still hold before it, after a five-frame median.
The rise to "set" and one- or two-frame jumps don't count as a start. Where the hip jumps 0.4 body
lengths between frames twice or more around the start, the start isn't timed, because the model is
switching between runners. Distances (first step and the 0.5 s hip distance) are now withheld
when the camera is at an angle to the run, as lean angles already were
(`src/tests/measurement/measurement-engine.test.ts`, "a start from blocks with a noisy track").

Not measured on these clips, and why:
- Trunk and shin angles at the start and both distances: the camera is at about 45° to the run.
- First step time: the plan samples the start at 30 frames a second, enough for foot contacts,
  but the first foot's lift-off and next contact weren't both found.
- The model follows one person per frame and has no identity across frames, so with several runners
  it can switch between them; with one runner in the picture this doesn't arise.
- The compilation is edited (text, cuts, a hand-held moving camera) and can't be measured.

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
