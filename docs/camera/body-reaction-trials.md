# Body reaction trials (React: Tap or Body)

Roadmap step 5, Vanta side. Branch `feat/body-reaction-trials`, on top of
`feat/movement-engine-hardening` (#36).

## What the athlete sees

1. **React game page** (`/app/arena/games/react`): an Input choice, Tap or
   Body. Tap is the default and plays the existing React game unchanged. Body
   only shows when the switches below are on, the app is not in demo mode, and
   the signed-in athlete's age group is 18 or older. Under-18 and unknown age
   groups see no Body choice; the server checks again when a session starts.
2. **Body** starts a Move on Cue practice session (`/app/arena/play/<attempt>`),
   which uses the shared movement engine and the one camera hook. There is no
   second camera or pose tracker.
3. Before the camera: safe-space instructions, a camera-estimate note, a cue
   choice (Visual, or Visual + tone) and a sensitivity choice.
4. Camera on, then: hold still for the still reading, stand in the middle, a
   random wait of 1.5 to 4 s, then a big cue: step left, step right, or jump.
   Six rounds, never the same cue twice in a row.
5. Each round shows its outcome: the time, too early, wrong way, missed,
   unclear, or lost tracking. Pause, Resume, Exit and "Take the still reading
   again" are always on screen. Hiding the page or locking the phone pauses
   and turns the camera off.
6. Results (`/app/arena/result/<attempt>`): valid and invalid rounds, median,
   best valid time, consistency, false starts, direction accuracy, tracking
   interruptions, cue mode and the measurement source, labelled
   "Camera-estimated response time".

The game's own page `/app/arena/games/move-on-cue` holds the body practice
board.

## Scoring and storage

- Body results are **practice only** (`score_authority` practice). The Arena
  only allows official scores for measurement classes the server validates,
  and `camera_estimated` is not one of them. Nothing here changes that.
- The server rebuilds the seeded rounds, rejects impossible outcomes (a valid
  move in the wrong direction, an early time above the floor, a move faster
  than the time the session could have taken) and reclassifies times outside
  the floor or window before saving.
- The comparable key holds `input=body`, `trial=choice` and the cue mode, so
  Visual and Visual + tone have separate boards, and neither mixes with tap
  React. Older Move on Cue rows (preview only) keep their own key.
- Tap React scoring, its rules and its board are unchanged.

## Switches

| Switch | Default | Gates |
| --- | --- | --- |
| `NEXT_PUBLIC_ENABLE_REACT_BODY_INPUT` | off | the Body choice on the React page |

Body also needs `NEXT_PUBLIC_ENABLE_GAME_MODE`, `NEXT_PUBLIC_ENABLE_LIVE_CAMERA`
and `NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES`. All four are off unless set.

## How a body response time is measured (reaction-trial-v1)

The same timing judge runs in Vanta and GameSpeed. It is
`reaction-trial.ts` (judge) and `reaction-session.ts` (round flow), copied
into both repos (only an import path differs) with the same fixture file
(`reaction-trial-v1.json`), so a rule change has to be made in both apps.

**Clock.** One monotonic clock: `performance.now()` and the timestamps that
`requestAnimationFrame` passes in. `Date.now()` is never used for a body time,
because it can jump when the phone's clock is corrected.

**When the cue is presented.** The cue time is the timestamp of the first
animation frame that draws the cue on screen. The app sets the cue in its
state, waits for the next animation frame, and records that frame's timestamp.
It does not use the moment the code decided to show the cue. If a sound plays
with the cue, it starts on that same frame, but the time still comes from the
picture: phone speakers start late by an amount that differs between phones,
and nothing is added or taken away for it.

**When movement is detected.** The response time is the movement engine's
`startedAtMs` for the move, minus the cue time. `startedAtMs` is the camera
frame where the body first left the still position, not the later frame
where the engine became sure. So the time does not grow with the engine's
confirmation delay. The camera's own delay (light to frame, usually tens of
milliseconds) is still inside the number. It is never subtracted, because it
is not known for a given phone.

**Frames taken before the cue.** Each camera frame carries the video's own
media time. The judge stores the newest media time it has seen when the cue is
drawn. A move whose start frame has a media time at or before that is a false
start (`stale_frame`), even if it is processed after the cue. A frame captured
before the cue can never make a valid response.

**Invalid frames.** A move with confidence under the minimum (0.5) is
`low_confidence` and counts as invalid, not as a miss. The first outcome in a
round is final: later moves, repeats and corrections in the same round are
ignored.

**Tracking interruptions.** If the body is lost after the cue, the round is
`tracking_lost`. If camera reads stop for longer than the gap limit after the
cue, the round is `frame_gap`, including when no read comes at all. If the app
is paused or hidden after the cue, the round is `interrupted`. All three are
invalid and are counted as tracking interruptions. If the body is lost before
the cue, the round restarts and nothing is recorded.

**Moving too early.** A move during the wait is a false start (`before_cue`).
A lean still held when the cue is drawn is a false start (`moving_at_cue`). A
move that starts after the cue but faster than the floor (180 ms) is `early`
and counts as a false start. The floor is a game rule to catch guesses, set
from common sports-timing practice; it is not a claim about how fast a person
can respond.

**Frame rate.** A slower camera does not change the rules. It makes times
coarser: at 30 frames a second a move can only start on a frame about every
33 ms, so a result is accurate to about one frame. A slow camera that skips
longer than the gap limit makes rounds invalid instead of slower. The frame
rate is not used to adjust or scale any time.

**What the number is.** A camera-estimated response time: from the cue frame
on screen to the first camera frame of the body's move, as this phone saw it.
It is not a laboratory reaction time and not a measure of processing speed.

**Summary.** Median and best come from valid rounds only, and need at least 3
valid rounds. Consistency is the mean distance of valid times from their
median (also 3 or more). Direction accuracy is only shown for choice trials.

**Kept apart.** Touch and body results are never compared or pooled. Simple
and choice trials, visual, sound-only and combined cues, and different move
sets each have their own records and personal bests.

## Files

- `src/lib/capture/reaction-trial.ts`, `reaction-session.ts`: the timing judge
  and round flow (shared with GameSpeed).
- `src/lib/arena/move-on-cue.ts`: rounds, rules, summary, server check.
- `src/components/arena/move-on-cue-play-panel.tsx`: the play screen.
- `src/components/arena/body-reaction-breakdown.tsx`: the result card.
- `src/components/arena/arena-pack-hub-screen.tsx`: Tap or Body choice.
- Tests: `reaction-trial.test.ts`, `reaction-session.test.ts`,
  `arena-move-on-cue.test.ts`, `move-on-cue-play-panel.test.tsx`,
  `react-body-input.test.tsx`, `body-reaction-breakdown.test.tsx`.

## Not shown by the tests

All tests use made-up frames. They do not show how real phones, light,
clothing, distance or speakers behave, or how close the camera estimate is to
a real response time. That needs the phone checks in `release-gates.md`.
