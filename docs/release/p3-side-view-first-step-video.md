# Consented side-view first-step video

The movement proof at `9954235071abf66140753a85d99d915853b726eb` ingested a real clip and MediaPipe rejected it. A later positive-path assessment needs a different recording. This document defines that recording. It does not supply the file, and it does not claim a score.

## Why the current clip cannot be reused

Commons file "Humans running in place on water at simulated reduced gravity" (PLOS ONE, Minetti et al., CC BY), local sha256 `4efce2300ba95f93660c878a7f9adfbd6c6861e90c5cb72a2a4e54cb6f8e4ade` on the disposable run:

- several people are in frame
- they are running in place, not taking a first step
- the camera is not a sport side view of one athlete
- MediaPipe returned `multiple_people`, 0 pose frames, and the adapter stored `primary_score` null, `next_action` review, `published_to_athlete` false until a coach explicitly published the insufficient result
- the coach cue that matches the clip is: the clip does not show a side-view first step

Using that file again would repeat the ungraded path. It is the correct fixture for the rejection path only.

## Recording requirements

| Requirement | Acceptance check |
| --- | --- |
| One person | A second person, a reflection that reads as a second person, or a crowd fails `multiple_people` before a score exists. |
| Side view | Camera perpendicular to the direction of travel. Face-on or three-quarter is a different angle than `cameraAngle: side`. |
| First step | From a still athletic stance into the first acceleration step. Running in place does not satisfy the movement id `first-step-acceleration`. |
| Full body | Head, both feet, and the ground contact are inside the frame for the step. |
| Stable camera | The camera stays fixed. A pan that loses the feet makes the sample unusable. |
| Duration | Long enough to show the setup and the first step. The rejected clip was 5.993 seconds and was still rejected for content, so duration alone is not acceptance. |
| Container | `video/mp4`, `video/quicktime`, or `video/webm`, at most 150 MiB, matching `src/lib/uploads/upload-validation.ts`. |
| Consent | The person in the frame, or their guardian if they are a minor, agrees in writing to this specific assessment use. Store the consent reference with the capture. A stock clip of other people is not a substitute. |
| Identity | The capture is uploaded by the synthetic or pilot athlete who owns it, into that athlete's storage prefix. |
| Environment | Isolated preview Supabase only. Do not upload the file to project `puwjpnmlfwaxtrjtxxsj`. |

## What a later positive path must show

- Storage object owned by that athlete, readable by the rostered coach, denied to the other family.
- MediaPipe returns pose frames and does not set `multiple_people`.
- The persisted analysis has a server-written score provenance that matches those frames.
- A coach review is a human note on that analysis. The review does not invent a score the adapter did not write.
- The signed Houze report uses the persisted row, and the next action after refresh cites that row's time.
- A second upload of the same body and idempotency key is a duplicate, not a second improvement.

Until those rows exist, the athlete-facing state remains needs-review or recapture. No performance improvement is claimed from the ungraded clip.
