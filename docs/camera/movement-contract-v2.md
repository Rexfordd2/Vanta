# Movement engine and event contract v2

Version: `movement-v2` (event schema 2). Written 2026-12-28.
Vanta and GameSpeed hold the same engine, the same rules and the same shared
test file. Keep them identical: change both apps in the same way, or neither.

| | Vanta | GameSpeed |
| --- | --- | --- |
| Engine | `src/lib/capture/movement-engine.ts` | `src/input/movementEngine.ts` |
| Diagnostics, camera owner, loop counts | `src/lib/capture/movement-diagnostics.ts` | `src/input/movementDiagnostics.ts` |
| Diagnostics panel | `src/components/arena/movement-diagnostics-panel.tsx` | `src/components/MovementDiagnosticsPanel.tsx` |
| Camera loop | `src/components/arena/use-live-movement-camera.ts` (Collapse Runner, Move on Cue, Live Beat) | `src/components/BodySwipeSession.tsx` (Swipe Strike, Reaction Benchmark, Scan check) |
| Shared cases | `src/tests/fixtures/movement-engine-v2.json` and `src/tests/movement-engine-v2.test.ts` | `src/tests/fixtures/movement-engine-v2.json` and `src/tests/movementEngineV2.test.ts` |

The engine file is the same in both apps except its one import line, and the
fixture file is the same byte for byte. Contract v1 (`movement-contract-v1.md`)
stays in place: v1 events are still available through `toContractV1Event`.

## The event

Every confirmed move is one `MovementEventV2`:

| Field | Meaning |
| --- | --- |
| `schema` | Always 2. |
| `id` | `mv-1`, `mv-2`, ... unique within one engine (one camera session). |
| `type` | `lean`, `jump` or `squat`. |
| `direction` | `left` or `right` for a lean, `up` for a jump, `down` for a squat. |
| `startedAtMs` | Monotonic time (performance.now) when the move began. For a squat this is when the hold started. |
| `detectedAtMs` | Monotonic time when the engine confirmed the move. |
| `confidence` | The lowest visibility of the four points used (both shoulders, both hips), 0 to 1. This is the tracker's own visibility score, not a probability that the move was real. |
| `calibration` | `calibrated` for camera moves. |
| `inputSource` | `camera`, `keyboard` or `touch`. Keyboard and touch moves use `manualEvent` and get the same shape. |
| `trackingQuality` | `good` (all four points at 0.7 or more), `low` (above the 0.55 floor) or `lost`. |
| `engineVersion` | `movement-v2`. |

Supported moves are lean left, lean right, jump and squat. `PLANNED_MOVEMENT_TYPES`
lists step, arm raise, turn and hop for later. The engine never emits them; a
test checks that.

Raw camera frames and pose points never leave the device. The engine reads four
points from each frame and keeps only running averages; no frame or point list
is stored, logged or sent.

## How moves are read

All limits are shares of the player's own body, not pixels: leans in shoulder
widths, jumps and squats in torso lengths (shoulders to hips), measured from a
still reading taken when the player stands in view. The numbers below are the
ones contract v1 already used, kept so gameplay feels the same; they are game
tuning, not physiological claims, and they need checking on real phones.

- **Still reading (calibration):** at least 0.9 s and 8 frames of standing still,
  where still means within 0.08 shoulder widths of the running average. One odd
  frame is allowed. Before, it was 30 frames within a fixed 0.012 of the picture
  width, which depended on the phone's frame rate and on how far away the player
  stood, and could stall on a noisy camera. After 8 s without finishing,
  `calibrationStuck` turns on so a game can show help.
- **Smoothing:** the same 0.55 blend per 33 ms frame, now scaled by the real time
  between frames, so a 15 fps phone and a 60 fps phone smooth the same amount
  per second.
- **Lean:** enter a side past 0.42 shoulder widths, return to the middle under 0.25.
- **Jump:** shoulders up 0.2 and hips up 0.14 torso lengths to start; it stays a
  jump until they drop under 0.12 and 0.08.
- **Squat:** shoulders down 0.3 torso lengths to start, stays a squat until above
  0.22, and counts after a 200 ms hold, timed from its start.
- **Sensitivity:** low multiplies every limit by 1.25, high by 0.75.
- **One move per change:** a lean counts as it crosses into a side, a jump as it
  leaves the ground, a squat once per hold. Any two moves are at least 250 ms
  apart; extra ones are counted as held back (`duplicatesSuppressed`).
- **Tracking blinks:** up to 250 ms without a body keeps the current move held,
  so a held lean is not counted twice when tracking comes back. After a longer
  gap, the engine waits for one neutral frame before counting again.
- **Drift:** while the player stands in the middle and close to the still
  reading, the reading follows slowly (a step forward, the phone settling).
- **Distance change:** shoulders more than 25% wider or narrower than the still
  reading for 0.7 s while standing in the middle starts a new still reading.
- **Orientation:** turning the phone starts a new still reading.
- **Mirroring:** front camera pictures are mirrored by default, so the player's
  left is left on screen. `mirrored: false` is for a rear camera.

## Camera lifecycle rules

- One camera owner at a time (`claimCamera`). A second camera screen tells the
  first to stop.
- One read loop per stream. A session number is checked after every wait, so a
  stop, or a stop and a quick restart, can't leave an older start holding a
  stream or running a second loop.
- The camera stops on stop, screen hidden, page left (`pagehide`), the camera
  track ending from outside (another app, a permission change) and unmount.
- A tracker that fails to load is not cached, so the next start tries again.
- Every reader of the shared VIDEO tracker takes timestamps from one rising
  clock (`nextVideoTimestampMs`). Vanta's joint map overlay used to count its
  own timestamps from zero, which a second screen or a remount could break.
- Vanta's joint map overlay now books its next read only after the last one
  ends. Before, a timer queued a frame callback every tick; in a background tab
  they piled up and all ran on return, which could trip its slow-frame stop and
  turn the joint map off ("restart failure").
- Reads skip when the tab is hidden and when the camera has no new frame.
- If reads get slow (the slowest 5% of the last 30 reads over 40 ms), the loop
  reads less often, in 16 ms steps up to every 66 ms, and steps back after 90
  fast reads in a row. This changes how
  often the body is read, never the scoring rules. Diagnostics show the current
  pace.

## Diagnostics

Shown only in a local dev build or a preview deployment, and only when the
address has `?movementDiagnostics=1`. Nothing is sent anywhere. The panel reads
the numbers once a second.

Shows camera frames per second, tracker runs per second, tracker time (mean and
p95), the read pace, skipped reads (no new frame, hidden, not ready, error),
live loop and camera track counts, calibration failures, mean tracking
confidence, browser processing time (mean and p95), moves and held-back
duplicates, and time out of frame.

**Copy report** (added on `feat/diagnostics-report`) copies a plain-text
summary of the camera session for a phone-test message: the game, the browser
and screen the phone reports, the low, median and high frame and tracker rates,
the worst tracker and processing times, the lowest tracking confidence, skipped
frames, calibration failures, moves and time out of frame. GameSpeed's Scan
Check adds its head reading (how still the turn value stayed, the furthest turn
each way, classes and which points were used). The report keeps working after
the camera turns off and starts over with the next camera session. If the
browser refuses the clipboard, the text shows in a box to select. It never
holds camera images or body points, and it goes nowhere unless the tester
pastes it.

Browser processing time covers only the work inside the browser for the frame
that confirmed a move. It leaves out camera capture, video decoding and the
screen, so the real time from a body moving to the game reacting is longer.
Measuring that needs a high-speed video of the phone.

The preview check relies on Vercel's framework variables
(`NEXT_PUBLIC_VERCEL_ENV` in Vanta, `VITE_VERCEL_ENV` in GameSpeed). That
Vercel exposes them on these projects has not been checked yet.

## What the tests show and don't show

The shared cases are made-up frames (28 cases, the same in both apps): still
standing, each move, small unintended sway, held moves, tracking blinks and
long losses, partial view, low visibility, rear camera, wobble near the limits,
slow moves, 15 and 60 fps with uneven timing, a noisy still reading, small and
large bodies, stepping closer, and moves inside the cooldown. Run against the
same frames, contract v1 counts a held lean twice after a tracking blink and
never finishes the still reading in the noisy, near-limit and 15 fps cases.

They show the rules work as written. They don't show accuracy on a real phone,
in real light, or for real bodies. That needs the phone checks in
`release-gates.md`.
