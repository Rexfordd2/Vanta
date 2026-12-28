# Live form coach (adults-only beta)

Branch `feat/live-form-coach`, stacked on `feat/body-reaction-trials`.
Switch `NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH`, off by default. It also needs
`NEXT_PUBLIC_ENABLE_LIVE_CAMERA`.

## What it is

A short on-screen cue on the Grade screen's live camera while the camera is
open (before and during recording), such as "Point shin where you push." It is
text only. Vanta keeps the microphone blocked, and the coach makes no sound.

Route: `/app/grade`, then open the live camera.

## Where the cues come from

The coach adds no new rules. About once a second it runs the existing
production rule engine (`productionHybridAdapter`, the same one that grades
uploaded clips) over the last two seconds of live pose landmarks, for the
movement and camera angle already picked on the Grade screen. It shows that
result's primary cue (`shortCue`, or `athleteCue` when there is no short form)
from the existing cue library in `src/modules/cues/library.ts`, tied to the
primary fault from `src/modules/faults/registry.ts`.

It follows the engine's own gates:

- fewer than `MIN_FRAMES_REQUIRED` usable frames: "warming up", no cue
- the engine's capture check says recapture, or confidence is under the abort
  threshold: no cue, "needs a clearer full-body view"
- the engine would not publish the result to the athlete
  (`publishedToAthlete` is false, for example a front view of a sprint): no cue,
  "needs a clearer full-body view"

No fault, joint-angle limit, score range or confidence threshold was added or
changed.

## Display pacing (provisional)

These values only pace the display. They are not physiological thresholds.
They are in `LIVE_FORM_COACH_TIMING` in `src/lib/capture/live-form-coach.ts`.

| Value | Setting | Why |
| --- | --- | --- |
| Pose window | 2,000 ms | Long enough for the engine's minimum frame count at slow phone rates |
| Engine runs | at most every 1,000 ms | Keeps the work off most frames |
| Cue stays up | 3,000 ms | Readable mid-set |
| Same cue again | not within 8,000 ms of the last time | Avoids nagging |
| Pose gap that clears the window | over 500 ms, or tracking lost | Never judges across a dropout |
| Joint visibility floor | 0.35 | Same floor as the live joint map |

All of these need a phone check before anyone relies on them.

## Privacy and storage

- Landmarks stay in memory for about two seconds and are dropped when the
  camera closes.
- Nothing from the coach is saved, uploaded, logged or sent. The recorded clip,
  its manifest and the official grade are unchanged.
- No new telemetry and no new dependencies.

## Who sees it

Only when both switches are on, demo mode is off, and the signed-in athlete's
saved age band is `18_plus` (checked on the server by the Grade page, using the
same adults-only check as the live games). Any error, a missing age band or any
under-18 band leaves it off. The age band is still self-set (see the blockers
in [README.md](README.md)).

## What the automated tests show, and what they do not

`src/tests/live-form-coach.test.tsx` and
`src/tests/live-form-coach-gate.test.tsx` use made-up pose frames only. They
show that:

- the cue on screen is exactly the one the existing engine names for the same
  frames
- unpublished or low-confidence results give no cue
- tracking loss and long gaps clear the window
- the engine runs at most once a second, a cue holds, and the same cue waits
  out its cooldown
- the coach saves and sends nothing, and an engine error gives no cue instead
  of breaking the camera
- the switch, demo mode and the adult gate keep it off

They do not show that the cues are right for a real athlete, that the timing
feels right, or that it runs smoothly on a phone.

## Known limits to check on a phone

- The engine was built to grade a whole clip of one rep. A rolling two-second
  window is a different use. On the made-up frames it names a fault almost
  every time, so the coach may cue too often. If it nags, the next step is to
  wait for a full rep (using the existing phase segmentation) before cueing.
- A front view of most movements is not published by the engine, so the coach
  will mostly say it needs a clearer view from the front. Side views get cues.
- The extra work runs on the phone once a second. Watch for freezes with
  `?movementDiagnostics=1`.

## Next version

`live-coach-engine.md` (branch `feat/live-coach-engine`) answers the first
known limit: it waits for a full rep using the existing phase segmentation,
needs the same fault on two reps in a row, and limits how often cues show. It
is behind its own switch, and v1 is unchanged while that switch is off.
