# Vanta V2 Phase 1: capture engine report

Branch: `feat/vanta-v2-motion-capture-engine` (baseline `f5e2b40`). Not merged, not deployed.
The engine runs only when `NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE` is set and never on Vercel production.

## Automated results (recorded 2026-12-12, Node 22.23, cloud Linux box)

| Check | Result |
| --- | --- |
| `npm ci` (incl. MediaPipe asset sync, model 5,777,746 bytes) | OK |
| `tsc --noEmit` | 0 errors |
| `vitest run src/tests/motion-capture` | 3 files, 36 tests passed |
| `vitest run` (whole repo) | 157 files, 1,511 tests passed |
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

## Real-model capture benchmark

Not run yet. Two things block it on this machine:

1. **No browser.** The cloud box has no Chromium, and fetching one was refused here, so the
   harness in `scripts/v2-capture-benchmark/` (V1 vs V2 with the real MediaPipe model in headless
   Chromium) has not been executed.
2. **No human test footage.** The repo holds only a tiny synthetic MP4 with no person in it,
   and outside clip libraries are not reachable from this machine.

Until both are solved, the numbers Phase 1 asks for (source vs processed frame counts,
effective sample rate, tracking coverage, latency, memory, failures, and three overlay frames
per movement) are not measured. Nothing in this report is an estimate.

### Running the benchmark on a laptop

```bash
npm ci
# clips.json: [{"id":"squat-side","path":"squat.mp4","movementId":"squat","cameraAngle":"side","tiers":["mid","high"]}]
node scripts/v2-capture-benchmark/run.mjs path/to/clips.json bench-out
```

It writes `bench-out/results.json` and three overlay PNGs per clip in `bench-out/frames/`.
