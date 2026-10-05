# Vanta CV Validation Matrix

Device / scenario matrix for the production upload + client MediaPipe path.
Status values: **Pass** / **Fail→Review** / **N/A** / **Limited**.

## Scenario matrix

| Scenario | Expected athlete outcome | Automated score? | Route |
|----------|--------------------------|------------------|-------|
| Valid supported clip (side angle, one athlete, good light, MP4/WebM/MOV) | Graded result + “Automated analysis”; `analysis_status=graded` | Yes (if landmarks usable, ≥5 frames) | Auto publish when confidence ≥ medium/high rules |
| No person detected | Ungraded + tips; `analysis_status=needs_review` | No | Manual review |
| Multiple people in frame | Ungraded; `needs_review` | No | Manual review |
| Low visibility / dark / joints cut off | Ungraded or low-confidence hold | No synthetic metrics | Manual review |
| Low-confidence registered camera angle (e.g. front when side preferred) | Observability gate caps confidence below auto-publish | Metrics may be computed, athlete auto-publish blocked | Coach review |
| Unsupported movement camera angle | Ungraded / insufficient-data | No | Recapture / review |
| Clip too long (> 90s) | Pose extraction fails; insufficient-data | No | Manual review |
| Unsupported MIME (e.g. AVI) | Upload blocked client-side | N/A | Error on Grade |
| Empty `file.type` + valid extension | MIME resolved from extension; upload proceeds | Same as valid | Auto / review per pose |
| Upload interrupted | Error state; storage cleaned on failed stamp | No | Retry |
| Pose extraction timeout (> 45s) | Empty frames → insufficient-data | No | Manual review |
| WASM/model load failure (historical CDN CSP) | Mitigated by same-origin `/mediapipe/*` | No | Manual review |
| Low confidence after scoring | Score held; coach banner; **not** `graded` | Not published | Manual review |
| Manual-review routing | Coach queue | Coach may publish | Coach |
| No synthetic result (no frames) | Score 0, empty metrics, Ungraded | **Forbidden to invent** | Manual review |
| Repeated mount/unmount (live overlay when enabled) | No restart-loop crash; dispose landmarker | N/A | Cleanup verified in tests |
| Duplicate analysis trigger | Pipeline skips terminal / recent duplicate | Idempotent | No double write |

## Runtime assets

| Asset | URL (same origin) | Sync |
|-------|-------------------|------|
| WASM | `/mediapipe/wasm/vision_wasm_*.{js,wasm}` | `npm run mediapipe:sync` / `postinstall` |
| Model | `/mediapipe/models/pose_landmarker_lite.task` | Downloaded at sync time |
| Min usable frames | `MIN_FRAMES_REQUIRED = 5` | `landmark-extractor.ts` |
| Pre-score evidence gate | movement view + landmark visibility + temporal coverage | `src/modules/joint-map/observability.ts` |

**Do not** treat prior “upload smoke passed” evidence as pose-proven analysis when MediaPipe loaded from jsDelivr under a CSP that blocked WASM.

## Device limitations

| Platform | Upload grade | Live camera (`liveCamera=false` default) | Notes |
|----------|--------------|------------------------------------------|-------|
| Desktop Chrome | Supported | Opt-in only | Best MediaPipe WASM support |
| Android Chrome | Supported | Opt-in only | Empty `file.type` common — extension fallback required |
| iOS Safari | Supported for MP4/MOV | Opt-in; MediaRecorder often Limited | WASM memory pressure; long clips may timeout |
| iOS Chrome (WebKit) | Same as Safari | Same | Shares WebKit constraints |
| In-app WebViews | Limited | Usually unsupported | Prefer system browser |

## MIME / recorder

- Upload accept: `video/mp4`, `video/quicktime`, `video/webm` (+ `video/*` picker hint).
- Live record MIME: `pickSupportedRecordingMime()` via `MediaRecorder.isTypeSupported` (vp9 → vp8 → webm → mp4).

## Launch blockers (automated CV)

Documented for public claims:

1. **No server-side pose extraction** — automation depends on client WASM + sidecar.
2. **Live camera off by default** — not part of the closed-beta grade promise until flag QA.
3. **Multi-person / no-person / timeout** must never produce a believable fake score (covered by insufficient-data).

## Test coverage

See `src/tests/analysis-pipeline-hardening.test.ts`, `production-adapter.test.ts`, `capture-crash-containment.test.ts`, `grade-clip-flow.test.ts`, `low-confidence-routing.test.ts`.
