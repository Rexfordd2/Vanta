# Vanta V2 labeled clip corpus plan

> Plan only. Nothing here has been recorded, labeled or bought. It unblocks the rows marked
> BLOCKED in `VANTA_V2_ACCEPTANCE_REPORT.md` section 3 (V1 against V2 accuracy) and gate A and C of
> `VANTA_V2_RELEASE_PLAN.md`. Items marked **Founder decision** are not mine to settle.

## 1. What the corpus has to prove

For each movement profile, on real people filmed with ordinary phones:

| Question | Label needed | Compared against |
|---|---|---|
| Are joint positions and angles right? | Hand-placed landmarks on sampled frames | V1 and V2 landmarks and angles |
| Are events found at the right time? | Frame of onset, take-off, landing, rep bottom, ground contact, direction change, stop | V1 and V2 event times |
| Are reps counted right? | Rep count per clip | V1 and V2 rep counts |
| Is speed or height right? | Timing gates, jump mat or force plate, recorded at the same time | V2 calibrated velocity, flight time, jump height |
| Does calibration hold? | A reference object of known length in the shot | V2 pixels-per-metre and its calibration status |
| Are the technique verdicts right? | A coach's met / not met per criterion, made without seeing Vanta's result | V2 criterion verdicts and the correction it picks |
| Are results repeatable? | The same athlete repeating the same movement in one session | Spread of V2 values across takes |
| Is capture reliable? | Nothing extra: computed from the clip | Coverage, gaps, frames set aside, abstentions |
| Does "within uncertainty" behave? | Pairs of takes where the athlete deliberately changes one thing, and pairs where nothing changes | Phase 7 verdicts |

## 2. Consent, privacy and storage

- **Consent form: Founder decision.** Every person filmed signs a written consent that covers
  filming, storage, labeling by named people, use for measuring Vanta's accuracy, how long clips are
  kept and how to withdraw. The wording is for the founder and counsel (see
  `VANTA_ATTORNEY_REVIEW.md`); this plan does not draft it.
- **Adults only** for the first corpus. Minors need guardian consent and separate handling, and
  aren't needed to answer the accuracy questions.
- **Storage:** clips, labels, frames and overlays live only in the private bench repository
  (`vanta-capture-bench`) or a private store the founder chooses. Never in the public Vanta
  repository, never in Vanta's production storage, never in an issue, PR or chat.
- **File names carry no names.** Each athlete gets a code (A01, A02 …). The key linking codes to
  people stays with the founder, outside the repository.
- **Withdrawal:** deleting an athlete's clips and labels removes them from the next corpus version.
  Reports already written keep only aggregate numbers.
- **Faces:** clips aren't blurred (pose models need the whole body), so access to the private
  repository stays limited to the people doing the work.

## 3. What to record

### Tier 1 (first batch)

The four canonical movements plus the three lifts the Arena games reuse. This covers Core, Perfect
Rep, Flight, Launch, Beat Drop and three Just Lift challenges.

| Profile | Main view | Second view | Takes per athlete | Deliberate variations |
|---|---|---|---|---|
| `core.first-step-acceleration` | side | 45° | 5 | 2 with an upright trunk at the start |
| `core.sprint-mechanics` | side | — | 4 (10 to 20 m runs) | 1 at half effort |
| `core.jump-takeoff` | side | front | 5 | 2 with a shallow countermovement |
| `core.landing-mechanics` | front | side | 5 | 2 with stiff landings, 1 with knees caving in |
| `just-lift.squat-tempo-control` | side | front | 3 sets of 5 reps | 1 set above parallel, 1 set to a metronome |
| `just-lift.push-up-rhythm-test` | side | — | 3 sets of 8 reps | 1 set with hips sagging, 1 set to a metronome |
| `just-lift.lunge-flow-challenge` | side | front | 3 sets of 6 reps | 1 set short of depth |

- **Athletes:** at least 8 adults for Tier 1, mixed in height, build, skin tone, clothing and
  training level. 8 is the smallest number that gives a first estimate of error spread; it is not
  enough to claim a final accuracy figure.
- **Size:** about 8 athletes × 7 profiles × 1 to 2 views × 3 to 5 takes ≈ 300 to 400 clips.
- **Conditions:** most clips in good light with the whole body in frame. Also, on purpose, about
  one in ten with poor light, a cluttered background, loose clothing or the athlete partly out of
  frame, so abstentions and set-aside frames can be checked.

### Tier 2 (after Tier 1 is labeled)

The remaining challenge profiles: `just-lift.explosive-jump-timing`,
`just-lift.athletic-warmup-combo`, `apoc.escape-the-collapse`, `apoc.supply-run`,
`apoc.carry-the-wounded`, `apoc.outrun-the-horde`, `apoc.shelter-builder`,
`trial.first-step-explosion`, `trial.vertical-power`, `trial.deceleration-control`,
`trial.reactive-agility`, `trial.strength-endurance`. Same protocol, at least 5 athletes, 3 takes
each, in each profile's preferred view. React needs no clips: video never times it.

### Repeatability set

From 4 of the Tier 1 athletes: the squat, the jump take-off and the first step, 5 takes each, twice,
a week apart, same phone and set-up.

## 4. How to record

- **Phones:** every clip on one of the test phones in `VANTA_V2_DEVICE_TEST_PLAN.md`, through the
  phone's own camera app, so the corpus also tests real phone files. Note phone model and settings.
- **Frame rate:** 60 fps for everything. For jump take-off, landing and sprint clips, also a second
  phone at 240 fps slow motion on the same view, used as the timing reference.
- **Set-up:** phone on a tripod at hip height, 3 to 5 m away, horizontal for sprints and side-on
  movements, vertical for squats and push-ups, whole body in frame with room to spare.
- **Calibration object:** a stick or tape line of known length (1 m) on the floor in the plane of
  movement, visible in the first second of each clip.
- **Sync:** a clap in view of every camera and next to any timing device at the start of each take,
  so events can be lined up across devices.
- **Metronome:** for rhythm sets, played aloud from a speaker near the phone so the beat is on the
  recording (beats are read from the clip's own sound).
- **Clip length:** under 20 s and under 10 MB where possible, so clips fit the bench CI and the
  Drive transfer that worked before.
- **Log sheet per take:** athlete code, profile, view, take number, the deliberate variation if
  any, phone, frame rate, reference device readings.

## 5. Reference measurements

| Measure | Reference | Cost |
|---|---|---|
| Event times (take-off, landing, contact, onset) | 240 fps slow-motion phone, labeled frame by frame | None beyond a second phone |
| Jump height and flight time | Jump mat or force plate | **Founder decision** (paid, rented or borrowed) |
| Sprint and first-step time and speed | Timing gates | **Founder decision** (paid, rented or borrowed) |
| Distances and speed in metres | Calibration object plus tape measure | Low |

If no hardware is approved, the speed, height and distance rows stay BLOCKED and the rest of the
corpus still goes ahead.

## 6. How to label

- **Two independent labelers per clip** (for example two coaches, or a coach and a trained
  assistant), neither of whom sees Vanta's output. Disagreements are settled by a third person.
  Agreement between the two is reported too, because it sets the floor on how accurate Vanta can
  be shown to be.
- **Landmarks:** 19 body points (shoulders, elbows, wrists, hips, knees, ankles, heels, toes, nose,
  ears) on every key-event frame plus 10 random frames per clip. Points that can't be seen are
  marked hidden, not guessed.
- **Events:** the frame number of each event the profile measures (section 1), on the 60 fps clip
  and on the 240 fps reference where there is one.
- **Reps:** count, and the start, bottom and finish frame of each rep.
- **Technique verdicts:** for each criterion in the profile's scoring contract
  (`VANTA_V2_SCORING_REGISTRY.md`), met, not met or can't tell, plus the one correction the coach
  would give first.
- **Tool:** the labeling page in the private bench repository (`labeler/index.html`, built
  2026-12-14 at the founder's choice). It runs in a browser on the labeler's computer, never
  uploads clips, checks each file and compares two labelers (`labeler/README.md` there).

### Label file (one per clip, JSON, in the private repository)

```json
{
  "corpusVersion": "corpus-v1",
  "clipId": "A03-squat-side-t2",
  "athlete": "A03",
  "profileId": "just-lift.squat-tempo-control",
  "view": "sagittal",
  "phone": "iPhone 15, 60 fps",
  "variation": "above parallel",
  "calibration": { "objectLengthM": 1.0, "frame": 12, "endpointsPx": [[210, 1640], [720, 1652]] },
  "reps": [{ "start": 40, "bottom": 88, "finish": 131 }],
  "events": [{ "kind": "bottom", "frame": 88, "rep": 0 }],
  "landmarks": [{ "frame": 88, "points": { "left_knee": [402, 1210], "left_ankle": [398, 1540], "left_hip": null } }],
  "verdicts": [{ "criterionId": "squat.depth", "verdict": "not_met" }],
  "firstCorrection": "squat.depth",
  "reference": { "device": "none" },
  "labelers": ["L1", "L2"],
  "adjudicated": true
}
```

## 7. Freezing the corpus

- Each version gets a manifest listing every clip and label file with its SHA-256 and
  `corpusVersion`. Once frozen, a version is never edited; corrections make a new version.
- Split by athlete: about 70% development, 30% held-out test. Thresholds and tuning use only the
  development split. The test split is run once per candidate release and reported as is.

## 8. Comparison harness

Built in the private bench repository once the first labeled clips exist (not before, so it's
built against real files):

1. Run V1 (its 16-sample plan) and V2 on every clip in GitHub Actions with the real pose model, as
   the Phase 1 capture benchmark already does.
2. Match each output to the labels and compute, per profile, view and phone:
   - landmark error (pixels, as a share of body height),
   - joint-angle mean and 95th-percentile absolute error,
   - event timing error in milliseconds,
   - rep count exact-match rate,
   - calibration error against the 1 m object,
   - speed, flight time and height error against the reference device, where there is one,
   - technique verdict agreement with the coaches, and correction agreement,
   - repeatability across takes,
   - coverage, gaps, abstentions and set-aside frames,
   - Phase 7 verdicts on the deliberate-change and no-change pairs.
3. Write the results into `VANTA_V2_ACCEPTANCE_REPORT.md` section 3, replacing BLOCKED with
   PASS or FAIL against the agreed thresholds.

## 9. Pass thresholds: Founder decision (gate C)

Proposed starting points, to be agreed before the test split is run:

| Measure | Proposed pass |
|---|---|
| Joint angle | mean error ≤ 5°, 95th percentile ≤ 10°, and not worse than V1 |
| Event timing | ≤ 1 frame at the clip's frame rate (about 17 ms at 60 fps) for 90% of events |
| Rep count | exact on ≥ 95% of clips |
| Technique verdicts | agree with the adjudicated coach verdict on ≥ 85% of criteria |
| First correction | the same as the coach's on ≥ 70% of attempts |
| Repeatability | spread across takes smaller than the stated ± uncertainty |
| No-change pairs | never reported as achieved or improved |
| Capture | coverage ≥ 0.9 with the whole body in frame; abstains, never guesses, otherwise |
| Speed, height, time | within the stated ± uncertainty of the reference on ≥ 90% of takes |

Anything that would settle a wager has to meet these on the test split before Arena uses it.

## 10. What this needs from the founder

1. A consent form approved for this use.
2. At least 8 adult athletes for a recording session (about 2 hours each for Tier 1).
3. Two labelers, ideally coaches, and a choice of labeling tool.
4. A yes or no on renting or buying a jump mat and timing gates.
5. Agreement on the pass thresholds in section 9.
6. The 11 clips already in Drive, trimmed under 10 MB, can join the development split as unlabeled
   capture-reliability clips, or be labeled too if their athletes have consented.
