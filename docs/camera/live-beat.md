# Live Beat v2 (Beat Drop and Just Lift)

Live Beat v2 counts reps with the live camera and times each one against a
click track. It is an adults-only beta and a practice set: nothing is
recorded, saved or uploaded. Uploaded clips stay the official grade, and the
existing grading code is not changed.

Status: code and made-up frame tests only. Not checked on a phone yet. Passing
tests say the rules work as written, not that they are accurate on a real
phone.

## Where it lives

| Part | File |
| --- | --- |
| Supported movements and rep rules | `src/lib/game/live-beat-movements.ts` |
| Click timeline and audio-to-camera clock | `src/lib/game/live-beat-clock.ts` |
| Beat judge and results | `src/lib/game/live-beat-judge.ts` |
| Click track (synthesized, Web Audio) | `src/components/arena/live-beat-click-track.ts` |
| Live screen and results view | `src/components/arena/live-beat-arena-panel.tsx` |
| Beat Drop page | `src/app/app/arena/games/[gameSlug]/live/page.tsx` (v2 when the switch is on, the first squat screen otherwise) |
| Just Lift page | `src/app/app/arena/games/just-lift/live/page.tsx`, linked from the Just Lift home |
| Tests | `src/tests/live-beat-v2.test.ts`, `live-beat-arena-panel.test.tsx`, `live-beat-v2-gate.test.tsx` |

## Switches and gates

- `NEXT_PUBLIC_ENABLE_LIVE_BEAT`, off by default. `liveBeatEnabled()` also
  needs live camera and live movement games, so all of
  `NEXT_PUBLIC_ENABLE_GAME_MODE`, `_LIVE_CAMERA`, `_LIVE_MOVEMENT_GAMES` and
  `_LIVE_BEAT` must be on.
- Demo mode hides it.
- The server-side adult check (`getArenaAdultBetaAccessAction`) runs on both
  pages. Under 18 or a missing age band sees the blocked message and never
  the camera prompt. An error is not found.
- No microphone. The click is played, never listened to.

## Supported movements

The movement engine reads shoulders and hips only. A movement is offered only
when those four points can tell it apart.

| Movement | Counted from | Beat anchor (the moment timed) | Limits |
| --- | --- | --- | --- |
| Bodyweight squat | shoulders dropping past the squat line, held 200 ms (engine squat hold) | the first frame past the squat line | depth is not judged; a deep bow can count |
| Jump in place | shoulders and hips rising together | take-off frame | a fast rise on the toes can count |
| Alternating side step | shoulders shifting past the side line | the frame the line is crossed | a lean counts too; the same side twice is not counted |

Not offered, with the reason shown on the setup screen:

- Jumping jack: needs arms and feet, which the engine does not read.
- Push-up: needs a side view near the floor.
- Lunge: can't be told from a squat from the front.

## Rep rules (phase machines)

Each movement runs a small state machine on top of engine v2 events:

1. **Not ready**: no person, or tracking lost.
2. **Waiting for start**: standing in the start position for the engine's own
   cooldown (250 ms). No new body thresholds were added.
3. **Start**: ready for a rep.
4. **Initiated** (squat only): past the squat line, not yet held long enough.
   Coming back up here is a partial rep and is rejected.
5. **Required**: the engine confirmed the move. The rep's anchor is set and the
   on-screen call shows now, on the beat.
6. **Returning**: back to neutral; the rep is counted once neutral is reached.

- Duplicates: one long squat is one rep; the engine does not fire again until
  the move resets. A second rep matched to a beat that already has one is
  shown as "That beat already has a rep" and not timed.
- Tracking loss mid-rep drops the rep (`tracking_lost`) and goes back to not
  ready. Counting starts again once the start position is held.
- Weak tracking: a rep seen with tracking quality below good is counted but
  not timed.

## Timing source and clock

- A song's BPM does not give its phase (where beat one falls), and the music
  catalogue has no beat offsets. So the **click track is the timing source**.
  A song BPM entered on setup only sets the click tempo. No music is fetched,
  played or bundled.
- Clicks are synthesized oscillator blips, scheduled 0.3 s ahead.
- Each click's audio time is mapped to the camera's clock
  (`performance.now()`) with `AudioContext.getOutputTimestamp()`, or, where
  that is missing, `currentTime` plus output and base latency. A fresh sample
  is taken every time beats are scheduled, so clock drift can't build up. The
  largest correction seen is shown in the results.
- Count-in: 4 clicks, never scored. Reps during it are not timed.
- Audio start delay: the set starts 0.5 s after the tap so the first click is
  never cut off; timing uses when each click is heard, not when it was asked
  for.
- Pause, resume: beats not yet played are cancelled and given back. Resume
  plays a new count-in; beat numbers carry on. Time while paused is not
  scored.
- The phone stopping the sound (a call, another app): the set pauses with a
  message. Resume starts a new count-in.
- Leaving the screen or locking the phone: the camera hook stops the camera;
  the set ends and keeps its results.
- Subdivisions: half-beat clicks are an option and are never targets. "Every
  other beat" makes only every second beat a target.
- Playback rate: not supported. The click plays at a fixed rate and no song is
  played, so there is no rate to follow.
- Camera processing delay: **not subtracted** (the judge can take a measured
  delay, default 0). Reps can therefore read a little late. The results say
  so. A per-phone measured delay is a device-test item.
- Frame rate: the anchor is the first frame past the line, so a lower frame
  rate adds up to one frame of lateness. Scoring rules do not change with
  frame rate.

## Scoring

- Each rep goes to the nearest target beat within half a target interval.
  Further away is off the grid and not counted.
- On time: within 8 % of a beat either side. Credit then falls to 0 over the
  next 22 % of a beat. These are the same numbers beat-sync uses for
  plyometric onsets (`PLYOMETRIC_ONSET_WINDOW_FRACTION`,
  `PLYOMETRIC_ONSET_DECAY_FRACTION`), now exported by name. beat-sync's own
  values are unchanged (regression test).
- A target with no rep by the time its window closes is a missed beat and
  breaks the streak. A beat stays open while a rep that could land on it is
  in progress.

## Results

All labelled as live estimates; the uploaded clip stays the official grade.
Results say when each rep landed, never how well it was done.

Completed reps, timed reps, timing accuracy, mean absolute deviation, early
and on-time and late counts with mean early and late ms, best streak, missed
beats, rep pace spread (how even the time from anchor to finish was),
rejected reps by reason, tracking interruptions, clock correction, pauses.

## Tests (made-up frames)

Made-up landmarks go through the real movement engine v2: squats on the beat,
early, late, skipped beats, one long squat, a second rep on the same beat,
partial squats, tracking lost mid-rep and recovery, weak tracking, jumps,
alternating and same-side steps, 15, 24, 30 and 60 fps, the clock (count-in,
every other beat, half-beat clicks, drift, pause and resume), the judge's
numbers, the switch, the page gates, and the screen with a fake camera and
fake audio clock (count-in, on-beat squats, sound stopped by the phone, resume
with count-in, camera off mid-set, camera error).

## Phone checks still needed

- Clicks are heard in time on iPhone Safari and Android Chrome, including
  with Bluetooth headphones (Bluetooth adds delay the browser may not report).
- On-beat squats read as on time; record a side video with the click audible
  and compare.
- Measure the camera delay per phone; decide whether to subtract it.
- Squat, jump and side step each count once per rep at 2 to 3 m.
- Partial squats, leaning without stepping, and walking out of view behave as
  above.
- A phone call or another app's audio pauses the set; Resume counts in again.
- Locking the phone turns the camera light off.
- Under-18 account sees the blocked message and no camera prompt.
- The screen is readable at 2 to 3 m; reduced motion stops the ring moving.
- No freezes over a full 30 s set.
