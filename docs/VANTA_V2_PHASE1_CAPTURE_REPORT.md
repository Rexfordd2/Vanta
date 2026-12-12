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
