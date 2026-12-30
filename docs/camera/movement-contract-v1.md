# Movement contract v1

Version string: `movement-v1`. This document is kept word for word the same in
both repositories:

| Repository | Document | Code | Shared fixtures |
| --- | --- | --- | --- |
| Rexfordd2/vanta | `docs/camera/movement-contract-v1.md` | `src/lib/capture/live-movement.ts`, `src/lib/capture/movement-contract.ts` | `src/tests/fixtures/movement-contract-v1.json` |
| Rexfordd2/gamespeed | `docs/camera/movement-contract-v1.md` | `src/input/bodyInput.ts`, `src/input/movementContract.ts` | `src/tests/fixtures/movement-contract-v1.json` |

The two apps do not share a package. Each keeps its own copy of the code, and
each runs the same fixture file through it. When a rule here changes, change the
version string, the code in both apps and the fixture file in the same pull
request pair, and keep the fixture file byte for byte the same in both.

## 1. What goes in

One frame at a time, the pose landmarks of one person from MediaPipe Pose
Landmarker (BlazePose 33 points), in camera image space (x from 0 at the
image's left edge to 1 at its right edge, y from 0 at the top). The frame is
the raw camera picture, not the mirrored picture shown on screen.

- **Primary body.** When the landmarker returns more than one person, the reader
  uses the one with the widest visible shoulders (closest to the camera). When
  no person has both shoulders visible, it uses the first one returned.
- **Points used.** Shoulders (11, 12) and hips (23, 24). A point counts only when
  its x and y are finite numbers and its visibility is above 0.55.
- **Missing points.** When any of the four points is missing or below 0.55, the
  frame is `partial_body`. When no person is found, the frame is `no_body`.

## 2. Body reading

- x is mirrored (`1 - x`) so that a lean to the player's own right is a positive
  change, the way the selfie view looks.
- Shoulder centre x and y, hip centre y and shoulder width are taken from the
  four points.

## 3. Still reading (calibration)

- The player stands still for 30 frames in a row (about 1 second at 30 checks a
  second). A frame is still when the shoulder centre moved less than 0.012 in x
  and in y since the frame before. Any frame that is not still starts the count
  again.
- The still reading is the average of those frames. Shoulder width is never
  below 0.05 and torso length (hip y minus shoulder y) never below 0.08.
- A frame without the full body pauses the count and does not reset it.
- Recalibrate drops the still reading and starts the count again.

## 4. Live state

After the still reading, each frame with the full body gives a state:

- **Smoothing.** Shoulder x, shoulder y and hip y are smoothed with weight 0.55
  on the new frame.
- **Sensitivity.** Every threshold below is multiplied by 1.25 (low), 1 (medium)
  or 0.75 (high).
- **Lane.** Sideways shift = (shoulder x minus still x) divided by still shoulder
  width. From the middle, the lane moves to a side when the shift passes 0.42.
  It comes back to the middle when the shift drops under 0.25. It moves straight
  across to the other side when the shift passes 0.42 the other way.
- **Jump.** Shoulders rise more than 0.20 torso lengths and hips rise more than
  0.14 torso lengths, in the same frame.
- **Squat.** Shoulders drop more than 0.30 torso lengths.
- **Body lost.** A frame without the full body reports no lane, no jump and no
  squat, and clears the smoothing and the lane. When the body comes back, the
  first frame starts from where the body is now, not from where it was.

## 5. Move events

A move event detector turns the state into one-off moves: `left`, `right`, `up`
and `down`.

| Move | Fires when | Event time (`atMs`) |
| --- | --- | --- |
| `left` / `right` | the lane changes to that side (coming back to the middle is not a move) | the frame of the change |
| `up` | jump turns on | the frame it turns on |
| `down` | squat has stayed on for 200 ms | the frame the squat started |

- Only one move per frame. When two would fire in the same frame, the order is
  lane first, then up, then down.
- After a move, no other move fires for 250 ms (counted from when the move was
  confirmed).
- A squat fires once per squat. Standing up and squatting again fires again.
- A jump during a pending squat cancels that squat.
- Any frame that is not `ready` resets the detector, so a move is never carried
  across a moment out of view.
- Each event carries `atMs` (when the move started) and `confirmedAtMs` (when it
  was confirmed). Reaction times use `atMs`, so a squat is not 200 ms slower than
  a lean. Apps that score on confirmation must say so in their own docs.

## 6. Privacy rules that go with the contract

- Frames are read in memory and dropped. No frame, landmark, body reading or
  audio is saved or sent anywhere.
- Only the outcome of a game (moves, times, score) may be saved.
- The camera is asked for with `audio: false`.
- The camera stops when the game stops, when the screen is hidden, when the
  page is left and when the screen closes.

## 7. Fixture file

`movement-contract-v1.json` holds cases. Each case lists frames with a time in
milliseconds and a body reading in mirrored screen space
(`{ "sx", "sy", "hy", "sw" }`), `"partial"` for a frame without the full body,
or `null` for no person. A test turns each reading into four landmarks and runs
it through the reader and the move event detector, then checks the states and
events the case expects. Each case also gives its calibration frame count and
sensitivity.
