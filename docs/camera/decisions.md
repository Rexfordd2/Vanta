# Camera decisions (Vanta)

Each entry: the decision, why, and the date. Newest last.

1. **Live games are adults only during the beta** (2026-12-25). The camera games
   open only for athletes whose age band is `18_plus`. Everyone else gets touch
   play. GameSpeed follows the same rule.
2. **Nothing from the camera leaves the phone** (2026-12-25). Frames are read
   for body points in memory and dropped. No video, landmark or audio is saved
   or uploaded. Only the game outcome is saved.
3. **Live game scores are practice** (2026-12-25). They save with
   `score_authority = 'practice'` and never enter Arena results, rankings or
   prizes. Official scoring rules are unchanged.
4. **Live games sit behind their own switch** (2026-12-25).
   `NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES` and live camera must both be on.
5. **The microphone stays off** (2026-12-27). `microphone=()` stays in the
   Permissions-Policy header and the camera is asked for with `audio: false`.
   Voice cues wait until Guy lifts this.
6. **No shared package between Vanta and GameSpeed** (2026-12-27). The movement
   reader is copied into each app. A versioned movement contract and one shared
   fixture file keep the two copies the same.
   See [movement-contract-v1.md](movement-contract-v1.md).
7. **Reaction times use the move's start** (2026-12-27, contract v1). A squat is
   confirmed after 200 ms but timed from when it started, so it is not slower
   than a lean.
8. **The closest person is the player** (2026-12-27, contract v1). The capture
   landmarker finds up to two people. Live games read the one with the widest
   shoulders, so a person walking behind the player doesn't take over.
9. **Collapse Runner keeps its own squat rule** (2026-12-27). Its 0.25 s duck is
   part of the obstacle game, not a move event, so it doesn't use the move event
   detector.
