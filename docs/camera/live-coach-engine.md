# Live coach engine (experimental, Grade live camera)

Branch `feat/live-coach-engine`, stacked on `feat/diagnostics-report`.
Adults only, off by default, never for production until the gates below are
met for an exercise.

## What it is

An optional layer on the Grade screen's live camera. While the athlete records
a set, it can show one short cue at a time, taken from Vanta's existing cue
library, and after the set it shows a summary beside the grade. The official
grade still comes from the recorded clip, exactly as before.

It replaces the v1 form coach (`live-form-coach.md`) only when its own switch
is on. With the switch off, the Grade screen behaves as it did.

## Evidence review (12-28)

| Evidence | What it shows | What it does not show |
| --- | --- | --- |
| Live camera sign-off, PR #32 (merged) | Guy reported the camera check went well on 12-26 | Anything about form feedback |
| Collapse Runner, PR #33 | Automated tests only; no phone result is recorded for it in this repo or in the Gate 2 table | That a jump, squat or lean is read on a real phone, let alone judged for form |
| Movement diagnostics and Copy report, PRs #36 and #40 | The numbers a phone test can now capture (frame rates, tracker time, confidence) | Any result yet: no report has come back |
| v1 form coach, PR #38 | Cues come only from the existing engine; tests on made-up frames | Cue accuracy or rate on a real athlete |
| Analyzer and joint-map modules | Camera policies, required points, phase segmentation and confidence routing per exercise | Live use: they were built for one recorded rep |

Passing a movement game would only show that a movement is seen. It would not
show that a fault on that movement is judged correctly, live. So no exercise is
marked validated.

## First exercises

| Exercise | Live feedback | Cue angle | Why |
| --- | --- | --- | --- |
| Basic jump takeoff | experimental (needs the experimental switch) | side | Done in place, so the whole body stays in a still phone's view. Side is the preferred, fully scored angle. Phase segmentation finds countermovement to takeoff, so a cue can wait for a whole rep. |
| Landing mechanics | experimental (needs the experimental switch) | front 45 | Done in place, fewer required points (no arms). Front 45 is the preferred, fully scored angle. Side is only a fallback, so the coach stays silent there. |
| First step acceleration | unavailable | none | The athlete leaves a still phone's view within a step or two, and a live window rarely holds a full rep with every point visible. |
| Sprint mechanics | unavailable | none | Crosses the frame quickly, with motion blur, and a full foot cycle is rarely seen live. |

Unavailable exercises and wrong angles show a plain line on the camera view,
such as "Live feedback isn't available for this exercise yet."

## How a cue is chosen

1. Feedback available for this exercise and angle (`live-coach-exercises.ts`).
2. Tracking good enough: every required point from the movement contract seen
   in most window frames, and the existing capture gate does not say recapture.
   Otherwise the coach says "No feedback until your whole body is in view" and
   stays silent.
3. Capture gate confidence at the published level. Otherwise "Not sure from
   this view, so no cue."
4. A full rep found by the existing phase segmentation. Each rep is analyzed
   once; frames up to its end are dropped so the next rep starts fresh.
5. The existing analyzer's own routing publishes the result. Otherwise the rep
   counts as not scored.
6. The same fault on 2 analyzed reps in a row. A tracking dropout breaks the run.
7. One cue: the fault registry's severity first, then the cue library's
   priority. At least 5 s between any two cues, 15 s before the same cue again,
   and at most 2 showings of one cue per set (then it is held back).
8. A cued fault that is absent for 2 reps in a row is shown as resolved:
   "That cue hasn't shown on your last reps."

Changing the exercise or angle starts cue memory over. A camera stop, a hidden
page (lock, app switch) or the end of the set pauses the coach and stops any
speech.

All of these numbers are display pacing and tracking bookkeeping in
`LIVE_COACH_TIMING`. None is a physiological threshold. No new fault rule,
angle limit or score threshold was added.

## Outputs

- On screen: the cue text (default).
- Speak cues: the browser's own speech (`speechSynthesis`), off by default,
  shown only where the browser has it. It needs no microphone and there is no
  voice input. A new cue replaces speech in progress; nothing is queued.
- Vibrate: a short pulse where the browser supports it (most Android browsers;
  iPhone Safari does not), off by default.
- Silent: nothing during the set; the summary still shows after it.

Choices are kept in memory for the session only.

## Set summary

Shown on the Grade screen after Stop and Grade, beside the grade, with a Close
button. It lists reps read, reps not scored, the share of the set with clear
tracking, camera stops, each cue with how often it showed and whether it was
resolved or held back, faults seen on more than one rep, the parts that were
not judged, and the existing athlete explanation and detailed cue for each
fault named. It holds counts and cue ids only: no body points or frames.

## Switches

| Switch | Default | Effect |
| --- | --- | --- |
| `NEXT_PUBLIC_ENABLE_LIVE_COACH_ENGINE` | off | the engine in place of the v1 form coach; needs `NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH` and `NEXT_PUBLIC_ENABLE_LIVE_CAMERA`, so the server-side adults-only age band check applies |
| `NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL` | off | lets the two experimental exercises give feedback. Preview only. Leave it off in Production. |

With the engine on and the experimental switch off, both candidate exercises
show "Live feedback for this exercise is still being tested."

## Privacy and safety

- Same pose stream as the Grade camera. No second pose model or inference loop.
- Landmarks stay in memory and are dropped when the camera stops.
- Nothing is saved, uploaded or logged. The recorded clip, its manifest and the
  grade are untouched.
- Camera only. The microphone stays blocked.
- Cues are the cue library's own words. No diagnosis, injury prediction or new
  biomechanical claim.

## Automated tests (synthetic only)

`src/tests/live-coach-engine.test.ts`, `live-coach-output.test.ts`,
`live-coach-engine-gate.test.tsx`, `live-coach-engine-panel.test.tsx` cover:
stable movement, waiting for a full rep, intermittent landmark loss, missing
required points, wrong camera angle, low confidence (analyzer and capture
gate), repeated faults with cooldown and suppression, conflicting cues,
resolution, a change in the detected fault, exercise change, camera
interruption, a hidden page, speech interruption and speech errors, no
microphone request, the adults-only gate, both switches off by default, the v1
coach unchanged when the engine is off, the summary, and that the summary holds
no body points. These say nothing about accuracy on a real athlete.

## Validation required before an exercise can be marked validated

Per exercise, with an adult account, on iPhone Safari and Android Chrome, from
the exercise's cue angle at the distance the Grade screen asks for:

1. Tracking: required points stay in view for a full set; the coach is silent,
   not cueing, whenever they are not.
2. Rep detection: each rep is found once. Compare the summary's reps read with
   a count from a side video, for at least 20 reps.
3. Agreement: for each rep the coach cued, a coach reviewing the recorded clip
   agrees the named fault is present. Record agreement per fault; a fault that
   coaches do not agree on keeps that exercise experimental.
4. Agreement with the clip grade: the same reps, graded from the uploaded clip,
   name the same primary fault most of the time. Record the rate; the target is
   set with Guy before testing, not after.
5. Cue rate: no more than one cue every 5 s, and the athlete can read it mid-set.
6. Silence: front view (jump), side view (landing), stepping out of view and a
   second person behind all give no cue.
7. Speech and vibration: each works where offered, stops when the camera stops
   or the phone locks, and the camera prompt never asks for the microphone.
8. Performance: no freezes over a full set with `?movementDiagnostics=1`; attach
   a Copy report.
9. The recorded clip grades the same with the coach on or off.

Write the date, device and result in `release-gates.md`. Only then change that
exercise's `validation` in `live-coach-exercises.ts` to `validated`, in its own
reviewed change.
