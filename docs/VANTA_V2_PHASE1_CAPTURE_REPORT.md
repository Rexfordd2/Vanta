# Vanta V2 Phase 1: capture engine report

Branch: `feat/vanta-v2-motion-capture-engine` (baseline `f5e2b40`). Not merged, not deployed.
The engine runs only when `NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE` is set and never on Vercel production.

## Automated results (recorded 2026-12-12, Node 22.23, cloud Linux box)

| Check | Result |
| --- | --- |
| `npm ci` (incl. MediaPipe asset sync, model 5,777,746 bytes) | OK |
| `tsc --noEmit` | 0 errors |
| `vitest run src/tests/motion-capture` | 3 files, 41 tests passed (re-run 2026-12-13 after the fixes below) |
| `vitest run` (whole repo) | 157 files, 1,516 tests passed (re-run 2026-12-13) |
| `eslint` on changed and new files | 0 errors, 0 warnings |

What the engine tests cover (fake video source and fake detector, no real model):
measured frame rate and presented-frame timestamps, the seek-reported fallback with an
assumed rate, dense sampling inside motion windows above 25 Hz on a 30 fps clip, gaps left
as gaps (no invented landmarks), duplicate presented frames dropped, one model init and one
release per capture, abort, time-budget truncation, low-tier frame cap, clip-length and MIME
rejection, multiple-people sessions kept for review, the V1 sidecar bridge, and verification
frame selection.

## No-model measurements on a real clip (recorded 2026-12-13)

One founder-supplied iPhone clip reached this machine: a side-view sled pull, one person,
HEVC, 1920x1080 stored with a -90 degree rotation (1080x1920 portrait as displayed), 7.63 s.
The clip itself is not committed. These numbers come from `ffprobe` frame times and the
real planning code (`scripts/v2-capture-benchmark/plan-coverage.ts`); no pose model ran.

| Measure | Result |
| --- | --- |
| Decoded source frames | 229 |
| Frame intervals | 224 at 33.33 ms, 4 at 35.0 ms (iPhone variable timing) |
| V2 frame-rate probe, first 12 frames | 30 Hz, measured from presented frames |
| V1 plan, first-step movements | 16 frames (7% of source), 2.1 Hz, largest gap 802 ms |
| V1 plan, other movements | 16 frames (7%), 2.1 Hz, largest gap 533 ms |
| V2 coarse pass (sprint profile, every tier) | 46 frames (20%), 6.0 Hz, largest gap 168 ms |
| V2 ceiling, mid and high tiers, motion across the whole clip | 228 frames (99.6%), 29.9 Hz, largest gap 35 ms |
| V2 ceiling, low tier | 137 frames (60%), 18 Hz, budget-limited |
| Analysis canvas | V1 1080x1920 (full size); V2 360x640 / 540x960 / 720x1280 by tier |

The V2 rows are what the planner would sample. How many frames it actually samples depends on
where the model finds motion, so the dense pass is not measured until the model runs.

Finding: on a low-tier device the frame budget (180) caps an explosive clip that moves end to
end at 15 Hz dense, below the sprint profile's 24 Hz minimum. The engine reports this as
`budgetLimited`; Phase 2 should decide whether such captures go to review.

## Real-model capture benchmark (recorded 2026-12-13)

Run with the real model (MediaPipe tasks-vision 0.10.21, `pose_landmarker_lite`, IMAGE mode,
GPU delegate) in headless Chromium 148 on a GitHub Actions runner (ubuntu-24.04, 2 CPUs, 7 GB),
from a private benchmark repository that holds the founder's clip. No clip, frame or overlay is
committed to this repository. Read these numbers with three limits in mind:

- **The runner has no GPU.** Chromium emulates WebGL in software, so one inference takes
  1.3 to 2.5 s instead of the tens of milliseconds a phone takes. Latency here says nothing about
  phones. Frame counts, coverage, timestamps and failures do carry over.
- **The clip was transcoded.** Linux Chromium can't decode HEVC, so the workflow re-encodes the
  iPhone clip to H.264 with ffmpeg, keeping resolution, rotation and every frame time.
- **The 35 s loop budget was lifted** for the V2 coverage runs (`BENCH_LOOP_BUDGET_MS`), because at
  2 s a frame the budget would stop the engine after about 14 frames. With the normal budget,
  V2 returned 11 to 14 tracked frames per run; V1 returned none.

Sled pull, side view, 7.64 s, 229 source frames, mid tier, V2 commit `878e5aa`:

| Measure | V1 | V2 |
| --- | --- | --- |
| Outcome | `extraction_timeout`, 0 frames (35.9 s) | OK |
| Frames processed / source frames | 0 of 229 | 193 of 229 (84%) |
| Frames with a pose | 0 | 183 (tracking coverage 0.95) |
| Effective sample rate (whole clip) | 0 | 25.3 Hz |
| Rate inside the motion window (0 to 6.08 s) | n/a | 30.1 Hz |
| Largest gap between tracked frames | n/a | 133 ms |
| Timestamps from presented frames | n/a | 100% |
| Missing frames | n/a | 10, all `no_pose`; no seek, draw or inference failures |
| Region coverage | n/a | head, shoulders, torso, hips 0.94 to 0.95; knees 0.84; ankles and feet 0.87; elbows 0.47; wrists 0.51 |
| Model init | 4.7 s | 6.1 s |
| Inference p50 / p95 (software GPU) | n/a | 1,823 / 2,518 ms |
| JS heap before / after | 2.4 / 10.7 MB | 2.4 / 13.2 MB |
| Analysis canvas | 1080x1920 | 540x960 (2.1 MB) |
| Legacy sidecar size | n/a | 183 frames, 727 KB |

Three verification frames per run (start, peak motion, end) are saved as PNG overlays with their
presented media time, in the private repository only. Checked by eye: in the middle of the pull
the skeleton sits on the athlete. Elbows and wrists are the weakest regions, which fits a side
view where the far arm is hidden.

### Findings from the real-model runs

1. **The same athlete was being counted as two people (fixed).** The first runs ended
   `multiple_people` although only one person is in the clip. A diagnostic run showed the model
   returning a second pose on 31 of 119 frames, every one at least 63% inside the athlete's own
   box: a partial duplicate. That was just over the 25% gate. On 7 of those frames the duplicate
   was listed first, and the engine recorded its landmarks instead of the athlete's. V2 now takes
   the pose with the largest visible extent and counts another pose as a person only when less
   than half of it lies inside the athlete's box (`src/lib/motion-capture/pose-selection.ts`).
   After the fix: 0 second-person frames, 43 duplicate frames set aside, capture OK. The 25%
   gate and V1 are unchanged. The 0.5 cut-off is set from one clip and needs checking against a
   real two-person clip.
2. **A model that can't run was reported as "nobody in frame" (fixed).** With WebGL switched off,
   every inference throws. V1 reports that as `no_person`, and V2 did too. V2 now reports
   `inference_failed`, which the V1 bridge maps to `mediapipe_init_failed`.
3. **Half-in-frame frames are tracked as if whole (open).** The athlete walks into and out of
   shot. While part of the body is outside the frame, the model still returns a full skeleton at
   confidence 0.4 to 0.6, with misplaced limbs. Of 183 tracked frames, 47 have landmarks running
   past the frame edge or a body shorter than 15% of frame height. Those frames also produce large
   jumps in motion energy, so in the confirming run the "peak motion" verification frame landed on
   an exit frame (5.87 s) instead of mid-pull (3.07 s in the earlier run). Nothing is invented,
   but these frames shouldn't reach scoring as if the whole body were seen.
4. **On a low-tier phone, explosive clips can't reach their target rate (open).** See the
   no-model section: 180 frames caps this clip at 15 Hz dense against a 24 Hz target.

### Not yet tested

- Any real phone, iOS or Android, and any hardware GPU, so real latency and memory on device.
- HEVC decode (only the H.264 transcode was run).
- The other 11 founder clips: Drive's connector stops at 10 MB and they are 16 to 84 MB.
- A clip with a genuine second person, to check the duplicate rule doesn't hide one.
- Worker-thread inference and server-side batch processing (not built in Phase 1).

### Running the benchmark on a laptop

```bash
npm ci
# clips.json: [{"id":"squat-side","path":"squat.mp4","movementId":"squat","cameraAngle":"side","tiers":["mid","high"]}]
node scripts/v2-capture-benchmark/run.mjs path/to/clips.json bench-out
```

It writes `bench-out/results.json` and three overlay PNGs per clip in `bench-out/frames/`.
