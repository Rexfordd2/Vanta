# Rep Analysis (preview, adults only, off by default)

A rep-by-rep read of one clip the athlete picks. It lives at
`/app/grade/rep-analysis`, reached from a card at the top of the Grade screen
when it is on.

## Layout (analysis studio, 2026-12-29)

- Phone: once a clip is read, the setup folds into one summary line with
  "New clip". The video is pinned at the top (about 46% of the screen height)
  and carries the skeleton lines (cyan left side, lime right side), numbered
  joint markers with their live angle, the exercise and rep, and the set grade
  ("Not graded" with the reason when no rep scored). Under the video: play,
  a scrubber with rep bands coloured by score, playback speed (1x, 0.5x,
  0.25x) and a lines toggle. The panel scrolls under the pinned video: rep
  cards, the verdict, then tabs for Live (phase, graph, joints), the rep's
  numbers and checks, and Coach notes.
- Tablet and laptop (768px and up): the athlete frame widens to 72rem for
  this page only, with the video and panel side by side.
- Lines are blended between 12 Hz pose frames for smooth motion, but never
  across a gap over 250 ms. Read-outs use the nearest measured frame.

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

1. Grade shows the "Rep analysis · beta" card at the top; an under-18 account
   does not, and the page is not found for it.
2. Pick Jump takeoff, Side, enter height (5 ft 8 in should show 172.7 cm).
   The height box doesn't zoom the page when tapped.
3. Choose a clip of three or more jumps, filmed side on, whole body in view.
4. The setup folds into one line. Without scrolling you see the video with
   the grade on it, the controls, and the first rep cards.
5. Play: lines and numbered markers follow the body; the angle next to each
   marker changes; the travel and speed read-out at the bottom of the video
   moves; the graph's bright line and dot keep pace with the video.
6. Scroll the panel: the video stays pinned at the top.
7. Drag the scrubber and tap a rep card: the video, lines and numbers jump
   together. Try 0.5x and 0.25x. Turn lines off and on.
8. Live, Rep and Coach tabs each show their part; the verdict sits above them.
9. Film one jump with your feet cut off: that rep says not scored and why.
   A clip with no scored rep shows "Not graded" and the reason on the video.
10. Switch to Landing from front 45°: distances show as a share of height.
11. On a laptop or tablet the video and panel sit side by side.
12. Open a normal graded clip's Full breakdown: the grade shows at the top,
    or "Not graded" with the reason below.
13. Note the phone, browser, clip length, reps found and any rep or line that
    looked wrong, and send them back.
