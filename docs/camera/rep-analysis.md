# Rep Analysis (preview, adults only, off by default)

A rep-by-rep read of one clip the athlete picks, laid out as video on the left
and a data panel on the right (stacked on phones). It lives at
`/app/grade/rep-analysis`, linked from the Grade screen when it is on.

## Status

| Gate | State |
| --- | --- |
| Code implemented | Yes |
| Automated tests passed | Yes (synthetic pose only) |
| Preview deployment verified | Build only |
| Browser behavior verified | No |
| Physical device verified | No |
| Production verified | No; the switch is off |

Synthetic tests check the logic. They say nothing about real-world accuracy.

## Switches and gates

- `NEXT_PUBLIC_ENABLE_REP_ANALYSIS` (default false). Off means the page is not
  found and the Grade screen shows no link.
- Adults only: the same saved age band check as the other camera betas, on the
  server. Any error leaves it off. Never in demo mode.
- Exercises: only where the live coach is experimental or better, from the
  same camera views (`getLiveCoachAvailability`). Today that is jump takeoff
  from the side and landing from front 45°, and both need
  `NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL`. Sprint and first step are
  shown as unavailable.

## What it reuses, and what it adds

Reused, unchanged:

- Client pose extraction (`extractClientPoseFromVideoFile`) and movement-v2
  pose frames. No second pose model or loop.
- Rep detection from the live coach engine: the same rolling window, gap,
  evaluation interval and landmark share (`LIVE_COACH_TIMING`), with the
  existing phase segmentation.
- The capture gate (`assessJointMapCapture`), the production scoring adapter,
  the fault registry and the cue library.

Added:

- An opt-in dense sampling mode for the extractor (`denseSampleHz`, 12 per
  second, capped at 240 frames). Grading never sets it, so the production
  sample plan and its 28-frame cap are unchanged.
- Geometry for the panel: 2D joint angles in pixels, hip travel, speed.
- No fault rules, joint limits or score weights.

## The 0 to 100 score

- **Rep score:** the existing scoring engine's `totalScore` for that rep's
  frames, so it uses the existing metric weights and fault impacts. It shows
  only when the engine publishes the result (medium confidence or better).
- **Set score:** the mean of the scored reps, rounded. Reps that were not
  scored are left out and counted separately.
- The athlete's real grade for the clip is not changed, saved or replaced.

## Not scored, never guessed

A rep is marked "not scored", with the reason on its card and in the coach's
list, when:

- required body points were seen in under 80% of its frames,
- the capture gate says recapture or is below the published confidence (55),
- the engine declines to publish, or throws.

Checks are the exercise's existing fault definitions: fail when the engine
detected it, pass when the fault's metric was measured and the fault was not
seen, and "waiting" otherwise. Timing shows "waiting" when frames are more
than 200 ms apart.

## Measurements

- **Height scale:** cm per pixel = entered height ÷ standing nose-to-heel span
  in pixels (ankle when heels are not seen). The panel shows both numbers.
  There is no point on top of the head, so cm values read somewhat high.
- **Where cm applies:** side and front views. Other views (front 45° for
  landing) show travel as a share of standing height instead, and speed in
  share of height per second.
- **Travel:** hip centre height against the start of each rep, up positive.
- **Speed:** central difference over neighbouring frames no more than 400 ms
  apart, in m/s when cm applies.
- **Rep numbers:** lowering, pause and lift times come from phase events.
  Average lowering speed is travel between those events over their time.
- **Joints:** 2D angles as the camera sees them, numbered on the video and in
  the list. Not 3D.

## Verdict

One fix: the detected fault with the highest severity, then the most reps,
then cue priority. It shows the cue's short text, the measured metric (raw
value and its score), and the target as the fault registry's own detection
boundary ("score above N"). With no faults it says nothing was flagged; with
no scored rep it says there is no verdict.

## Coach and AI

- Two labeled sources. AI notes are detected faults with the engine's
  confidence. Coach notes pin to a rep or a time.
- A coach can agree with or override the AI verdict. An override shows both.
- The coach section lists reps the AI couldn't score.
- Coach notes are not saved yet. Storage is designed in
  `docs/coaching/draft-migrations/` and is not applied.

## Privacy

The clip is read on the device. Nothing from Rep Analysis is uploaded, saved
or sent anywhere: no video, frames, pose points or notes. Closing the screen
clears it.

## Phone checklist (adult account, preview only)

Turn on for Preview only: `NEXT_PUBLIC_ENABLE_REP_ANALYSIS=true` and
`NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL=true`, then redeploy the branch.

1. Grade shows the "Rep analysis (beta)" link; an under-18 account does not,
   and the page is not found for it.
2. Pick Jump takeoff, Side, enter height (5 ft 8 in should show 172.7 cm).
3. Choose a clip of three or more jumps, filmed side on, whole body in view.
4. On a phone the panel sits under the video; on a wide screen beside it.
5. Rep cards: one per jump; tapping one moves the video there.
6. Play: the phase bar lights one phase at a time, the graph marker moves
   with the video, numbered markers sit on the knee, hip, shoulder and hips.
7. Scale line shows your height and the measured pixel span; travel in cm.
8. Rep numbers show times and speeds, or "waiting" with a reason.
9. Film one jump with your feet cut off: that rep says not scored and why,
   and it appears in "Reps the AI couldn't score".
10. Switch to Landing from front 45°: distances show as a share of height.
11. Sprint and first step say unavailable.
12. Add a coach note to a rep and to a time, agree, then override: both
    verdicts show. Reload: notes are gone (not saved yet).
13. Note the phone, browser, clip length, reps found and any rep that looked
    wrong, and send them back.
