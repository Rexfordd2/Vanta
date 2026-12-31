# Movement Lab: grading any movement (plan and first slice)

Status: first slice built on branch `feat/movement-lab` (stacked on
`feat/analysis-studio`, PR 48), 2026-12-29. Switch off by default, adults only,
synthetic tests only. Nothing merged.

## Where Vanta stands today

| Area | Today |
| --- | --- |
| Pose tracking | MediaPipe on the device (`extractClientPoseFromVideoFile`), 33 body points, any body, any movement. Rep Analysis adds 12 frames a second. |
| Graded movements | Four, each with its own contract, faults and score weights: jump takeoff, landing, sprint mechanics, first step. |
| Rep Analysis | Jump takeoff (side) and landing (front 45°), behind the live coach's experimental switch. |
| Ranks and rewards | Arena rankings exist for server-scored captures and React timing. Camera games save as `practice` and never rank (decision 3). Achievements are a fixed list of four. |
| Ideas | None. The athlete has to know what to film. |

So the pose reader already sees any body doing anything. What stops "any
movement" is the grading, which is built one movement at a time, and the
lack of prompts telling people what to try.

## What grading any movement needs

1. **A general grader** that works on any clip without a movement contract.
   It reads measures that make sense for almost anything: range of the
   busiest joint, rhythm between repeats, left to right balance, rep count,
   peak speed of hands, knees and feet, hip lift, and how long the body held
   still. It never guesses: a measure it can't read is left out and says why.
2. **An ideas deck** that tells people what to film, by sport, with a
   "Surprise me" and a Freestyle card. Each idea says which measures count
   and what earns full marks.
3. **A takeaway** on every take: a letter grade (S to D), a 0 to 100 score, a
   tier (Rookie to Elite), the strongest measure and one fix for next time.
4. **Rewards** that don't need a server: personal bests and badges on the
   device.
5. Later: **specialist graders** for movements that earn one (the four
   existing ones, then the most-filmed ideas), **shared rankings** and
   **coach-made challenges**.

## Grade, rank and reward ladder

| Step | What it is | Needs | Status |
| --- | --- | --- | --- |
| 1. Lab grade | Provisional general grade, on device | Nothing new | Built (this slice) |
| 2. Personal bests and badges | Stored in this browser: idea id, best score, takes, date | Nothing new | Built (this slice) |
| 3. Saved lab history | Lab scores in History, across devices | A new table (scores only, no frames) | Plan, needs Guy's yes |
| 4. Friend and crew boards | Lab scores ranked inside a crew | Table plus Arena crew link; practice tier only | Plan, needs Guy's yes |
| 5. Ranked lab challenges | Weekly idea with a public board | Ranked camera design (`docs/scoring/ranked-camera-competition.md`): pools, server reconstruction | Plan, needs Guy's yes |
| 6. Specialist grades | Contract, faults and weights for a popular idea | Validation clips per movement | Plan |

Lab scores stay out of Arena results, rankings and prizes until step 5 is
reviewed. They are a different measurement class from the validated grade.

## The first slice (this branch)

- Route `/app/grade/movement-lab`, linked from a card on Grade.
- Switch `NEXT_PUBLIC_ENABLE_MOVEMENT_LAB` (default false). Adults only
  (`getArenaAdultBetaAccessAction`), never in demo mode.
- No age group on file (true for every account as of 2026-12-31): the lab,
  library and builder show a one-time age-group step instead of a 404
  (`AdultAgeGroupStep`, `saveAgeGroupAction`). 18 or older opens the page;
  13 to 17 needs a guardian's email and consent and stays closed; under 18
  never sees the camera. An age group on file is never changed.
- Ideas deck: Freestyle plus 21 ideas (squat rhythm, push-up tempo, max hop,
  skater hops, one-leg hold, plank lock, shadow combo, swing check, overhead
  reach, lunge line, high knees burst, groove check, defensive slides, jump
  shot rise, approach jump, arm swing, throw motion, fielder shuffle, A-skip,
  bounding, toe taps), filtered by sport. The sport chips always list
  Football, Basketball, Volleyball, Baseball, Softball, Track and Soccer first.
- Opens straight to an idea with `?sport=…&idea=…` (used by Solo mode's first
  session); an unknown idea falls back to the deck for that sport.
- Film it now (phone camera) or choose a clip. Read on the device with the
  existing extractor at 12 frames a second. The clip is not uploaded or saved.
- Result: the video with body lines, the grade, score, tier, strength, one fix,
  a bar per measure, and the reward.
- Code: `src/lib/movement-lab/` (`challenges.ts`, `general-grader.ts`,
  `rewards.ts`), `src/components/movement-lab/movement-lab-screen.tsx`.
- Tests: `movement-lab-grader`, `movement-lab-rewards`, `movement-lab-screen`,
  `movement-lab-gate`, on synthetic stick-figure clips.

What did not change: no migration, no new dependency, no production switch,
no microphone, nothing uploaded, the real Vanta grade and its scoring engine.

### How the lab grade works

- A frame counts as tracked when both shoulders, both hips and a knee are
  seen. Under 60% tracked, or under 12 tracked frames, the clip is not graded.
- Body length is shoulder centre to ankle centre (twice shoulder to hip when
  the feet are out of frame). Speed and lift are in body lengths, so distance
  from the camera doesn't matter.
- Repeats are counted on the joint that moved most, with hysteresis; when the
  two sides take turns (lunges, skaters, high knees) both sides count.
- Each measure scores against the idea's target. The targets are game targets
  for a provisional grade, not norms. The grade is the weighted mean of the
  measures that were read.

### Status

| Gate | State |
| --- | --- |
| Code implemented | Yes |
| Automated tests passed | Yes (synthetic pose only) |
| Preview deployment verified | Build only |
| Physical device verified | No |
| Production verified | No; the switch is off |

## Phone checklist (preview)

Guy's step first: in Vercel, Preview environment, add
`NEXT_PUBLIC_ENABLE_MOVEMENT_LAB=true`, then redeploy the `feat/movement-lab`
preview. Sign in, and save your age group (18 or older) when the lab asks.

1. Grade shows the Movement lab card. Tap it.
2. The deck shows ideas; tapping a sport narrows them; Surprise me opens one.
3. Squat rhythm, side view, about ten squats with "Film it now". It grades
   with 9 to 11 reps and a knee as the busiest joint.
4. One-leg hold, front view, 15 seconds. Stillness reads about the time held.
5. Max hop, side view, stand still a second first. Lift shows a share of body
   length; a bigger jump scores higher.
6. Freestyle anything. A grade, tier, strength and fix all show without
   scrolling past the video on a 390 x 844 phone.
7. A second take on the same idea shows "Your best is ..." or "New personal
   best".
8. Film with your legs out of frame. It says Not graded with the reason.
9. Turn the switch off and redeploy: the card and the page are gone.

## Exercise library

Every exercise in the exercise library is also a lab idea (`?idea=ex-...`),
and the deck links to the library and the workout builder. See
[exercise-library.md](exercise-library.md).

## Next slices

1. Phone-tune the bands from Guy's real takes (reps, stillness, lift).
2. Live mode: grade while filming, using the live coach loop, no recording.
3. Saved lab history (needs a scores-only table: Guy's yes).
4. Crew boards and a weekly lab challenge (needs the ranked camera design
   review: Guy's yes).
5. Coach-made ideas: a coach writes a prompt and picks the measures.
6. Promote the most-filmed ideas to specialist graders with validation clips.
