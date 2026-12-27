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
| Repeated mount/unmount (live overlay when enabled) | No restart-loop crash; dispose landmarker | N/A | Cleanup verified in tests (`live-camera-signoff.test.ts`); real-device pass pending |
| Duplicate analysis trigger | Pipeline skips terminal / recent duplicate | Idempotent | No double write |
| Phase proxy unresolved | Score uses existing metric window; phase evidence marked incomplete | No new phase-based score | Review/validation evidence only |
| Irregular frame timestamps | Temporal diagnostics marked review/insufficient; interval confidence reduced/zeroed | Existing metric path only | Do not use temporal feature for scoring |
| Force-like video metric | Explicit proxy/claim guard retained | Video score only; no GRF/impulse claim | Escalate to kinetics only when decision requires measured force |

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


## Joint-map validation gates before phase-aware scoring

Phase and temporal features are currently non-scoring. Promotion into a scoring formula requires all of the following:

1. **Event ground truth**
   - Freeze a representative clip corpus by movement, camera angle, device class, and athlete body size.
   - Label phase/event frames independently by qualified reviewers.
   - When available, pair contact/takeoff labels with force/timing instrumentation.

2. **Timing error**
   - Report absolute frame error and milliseconds error for each proxy event.
   - Report error distribution by camera angle and sampling quality.
   - Define a no-score/review threshold before using the event in an athlete grade.

3. **Repeatability**
   - Re-run identical immutable sidecars and confirm deterministic phase/metric outputs.
   - Measure within-session and between-session variation for comparable captures.

4. **Metric migration**
   - For each metric, compare the current legacy frame window with the proposed phase-aware window on the same corpus.
   - Require documented improvement or clearer construct validity before replacing the live formula.
   - Version the scoring model so historical results remain interpretable.

5. **Claim guard audit**
   - Video-only motion proxies must not be labeled as measured ground reaction force, impulse, RFD, joint moment, or tissue loading.
   - A measured kinetic claim requires the kinetics tier or a separately validated dynamics model.

## Cost-aware validation order

Validate the lowest-cost tier first:

`single-view 2D → dual-view 2D → calibrated multi-camera 3D → kinetics`

Do not purchase or operationalize a higher tier merely because it is more precise. Escalate when the lower tier cannot answer the decision-critical variable within the validated error boundary.
