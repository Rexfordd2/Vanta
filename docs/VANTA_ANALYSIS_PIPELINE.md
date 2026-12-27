# Vanta Analysis Pipeline

Production contract for grading athlete video. **Never present a synthetic score as analysis of an uploaded athlete.**

## Exact automated path

```
Upload clip (Grade → file picker)
  → validateVideoUploadFile (MIME via type or extension; size ≤ 150 MiB)
  → createRepCaptureAction (rep_captures, status=queued)
  → uploadRepVideoWithProgress (Storage bucket rep-videos)
  → stampRepVideoUploadAction (video_path + storage_bucket)
  → extractClientPoseFromVideoFile (browser MediaPipe PoseLandmarker)
       same-origin WASM: /mediapipe/wasm (synced from @mediapipe/tasks-vision)
       same-origin model: /mediapipe/models/pose_landmarker_lite.task
       samples ≤ ~6 fps, max 72 frames, rejects > 90s clips
       quality gates: no person / multi-person / low visibility / timeout / abort
  → uploadRepPoseSidecarFromClient (JSON LandmarkFrame[] sidecar)
  → triggerRepAnalysisFromCaptureAction
  → runRepVideoPipelineWithClient
       load pose: override → pose_frames DB → storage sidecar
  → runAnalysisForCaptureId
       orchestrateAnalysis → productionHybridAdapter
         LandmarkFrame[] → assessJointMapCapture
           camera support + landmark visibility + frame/time coverage
           → score | review-confidence-cap | recapture
         → extractMetricsFromFrames
              existing metric formulas → MetricObservation[]
              phase segmentation → timestamped video-derived proxy events
              temporal diagnostics → non-scoring interval/sampling features
              evidence graph → extractor-exact landmark provenance + phase context
         → planJointMapProcessing
              score_now | coach_review | recapture_same_tier | upgrade_capture
              records cheapest sufficient precision route; does not override score weights
         → scoreRep → confidenceRating
       OR insufficient-data (score 0, empty metrics, requiresReview)
  → writeRepAnalysis (rep_analyses + metric_scores / faults / cues)
  → rep_captures.analysis_status:
       graded        only when usable observations + non-empty metrics + not requiresReview
       needs_review  insufficient-data / low confidence / empty metrics
  → /app/processing/[repId] → /app/result/[repId]
```

**Self-hosted MediaPipe runtime**

| Asset | Path | Source |
|-------|------|--------|
| WASM glue + binaries | `/mediapipe/wasm/*` | `npm run mediapipe:sync` copies from `node_modules/@mediapipe/tasks-vision/wasm` |
| Pose Landmarker lite | `/mediapipe/models/pose_landmarker_lite.task` | Official Google model mirrored at sync time |
| License notice | `/mediapipe/NOTICE` | Apache-2.0 attribution |

CSP: same-origin `script-src` / `worker-src 'self' blob:` / `'wasm-unsafe-eval'`. **jsDelivr is not required** for core pose analysis.

`npm run mediapipe:verify` (also run from `preflight:repo` and `prebuild`) fails the gate if assets are missing after a clean install.

**Outputs when automation succeeds**

- `LandmarkFrame[]` from client MediaPipe (not server CV)
- Rule-engine `MetricObservation[]` + `MovementScoringResult`
- Joint-map observability decision and confidence cap in result notes
- Video-derived phase proxies + temporal sampling diagnostics in analysis notes/evidence
- Extractor-exact evidence graph with claim guards and precision-tier metadata
- Cost-aware processing recommendation (score / review / recapture / precision upgrade)
- **Important:** phase/temporal/provenance layers do not yet change legacy metric formulas or scoring weights
- Confidence band: high (≥80) / medium (55–79) / low (<55)
- Low confidence → `needs_review`, `published_to_athlete=false`
- Result UI labels **Automated analysis** vs **Coach-reviewed**

## Exact fallback path

When pose extraction fails or frames are unusable:

```
Upload still succeeds
  → no usable LandmarkFrame[] sidecar (or empty frames)
  → productionHybridAdapter → buildInsufficientMovementResult
       totalScore: 0
       metricScores: []
       confidenceScore: 12
       requiresReview: true
       publishedToAthlete: false
  → athlete sees Ungraded / Insufficient data / coach-review banner
  → coach review queue → submitCoachReviewAction → published_to_athlete
```

Failure reasons routed to review (no fake grade):

| Reason | Gate |
|--------|------|
| `wasm_unavailable` | MediaPipe failed to load |
| `decode_failed` | Video could not be decoded |
| `timeout` | Extraction exceeded 45s |
| `aborted` | User navigated away / AbortSignal |
| `clip_too_long` | Duration > 90s |
| `no_person` | No pose on sampled frames |
| `multiple_people` | Second pose on ≥25% of samples |
| `low_visibility` | Mean landmark visibility < 0.35 |
| `insufficient_frames` | < `MIN_FRAMES_REQUIRED` (5) |
| `unsupported_mime` | MIME/extension not accepted |
| Server missing sidecar | Same insufficient-data adapter |

**Status truth rule:** Workflow completion alone is **not** “analysis passed.”
`rep_captures.analysis_status = graded` requires usable landmarks, production adapter metrics, and no review hold. Otherwise persist `needs_review` (or `failed` / `grading_failed` on hard errors).

`manualReviewFallback` **does not invent scores of 50**. It returns the same insufficient-data shape.

Demo mode (`NEXT_PUBLIC_DEMO_MODE=true`) may use `mockAnalysisEngine` (seeded). That path is never used for production uploads.

## Live camera

| Flag | Env | Default |
|------|-----|---------|
| `FLAGS.liveCamera` | `NEXT_PUBLIC_ENABLE_LIVE_CAMERA` | **false** |

Live record UI is hidden unless the flag is on. When enabled, MediaRecorder → File → **same upload/analysis path**. Live overlay pose is readiness UX only; grading uses post-record extraction.

Restore only after verifying: stable callbacks/refs, one detection loop, full cleanup (RAF/intervals/streams/workers/model), throttled React updates, MIME via `MediaRecorder.isTypeSupported`.

### Sign-off status (branch `fix/live-camera-signoff`, 2026-12-27)

Code checks, covered by `src/tests/live-camera-signoff.test.ts` and `capture-crash-containment.test.ts`:

| Criterion | Status |
|-----------|--------|
| Stable callbacks/refs | Pose and readiness callbacks via refs; metronome effect depends on `rhythm.setBpm`, not the hook object (it rebuilt the metronome on every render while recording) |
| One detection loop | One pose loop (`CaptureJointMapOverlay`, `detectForVideo`); readiness loop samples brightness/motion only |
| Full cleanup | RAF/intervals cleared; stream released on unmount, on cancel, and when permission resolves after the panel closed; outside track end handled; overlay disposes only the VIDEO landmarker so upload sampling's warmed IMAGE landmarker survives; dispose during init no longer clobbers a newer instance |
| Throttled React updates | Pose/readiness snapshots kept in refs; state only when the visible summary changes (pose ≤1 s, readiness ≤2 s refresh) |
| MIME via `isTypeSupported` | Recorder built without `mimeType` when nothing is supported (iOS Safari records MP4); file type from `recorder.mimeType`; constructor/start failure is a readable error; `stop()` settles if the browser already stopped |
| Permission denial | `NotAllowedError` / `NotFoundError` / other / missing `mediaDevices` mapped to messages (unit tested) |

Still needed before turning the flag on: the real-device pass in `VANTA_CV_VALIDATION_MATRIX.md` (iOS Safari, Android Chrome, desktop Chrome/Safari; permission deny then allow; background the tab mid-record; open/close the camera 10 times), then set `NEXT_PUBLIC_ENABLE_LIVE_CAMERA=true` in a preview deploy first.

## Live movement games (Collapse Runner beta)

| Flag | Env | Default |
|------|-----|---------|
| `FLAGS.liveMovementGames` | `NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES` | **false** |

Only live when game mode, `liveCamera` and this flag are all on. Collapse Runner (`/app/arena/games/collapse-runner`) reads lane, jump and squat from the live camera on the phone (`src/lib/capture/live-movement.ts`); nothing is recorded or uploaded. The course is built from the attempt id; the phone reports one outcome per obstacle and the server rebuilds the course, checks the outcomes, lives, shield window and its own clock, and scores the run (`src/lib/arena/collapse-runner.ts`).

Beta limits: athletes whose `athlete_profiles.settings.age_band` is `18_plus` only (checked on start and on save; a missing age band is refused), solo only, kept off featured lists, events, parties and challenges. Runs save with `score_authority = 'practice'`, so they are not ranked. Ranked play would need the `challenge_attempts` integrity trigger to accept this game (it limits `server_local_device` to React).

## Metrics (no PII)

Emitted via `emitAnalysisMetric` / client `track`:

- `analysis_started`
- `pose_extraction_completed` / `pose_extraction_failed`
- `analysis_completed` (includes `analysisDurationMs`, `frameCount`, confidence band)
- `routed_to_manual_review`

## Feature flags

| Flag | Default | Role |
|------|---------|------|
| `clientPoseExtraction` | true | Browser MediaPipe before grade |
| `liveCamera` | false | Live record UI |
| `demoMode` | false | Seeded mock engine |
| `manualReviewFallback` | true | Product intent: prefer review over fake grades |

## Public AI-analysis claims

Truthful when:

1. A grade is shown only after usable `LandmarkFrame[]` → rule scoring, **or** after coach publish.
2. Missing pose → Ungraded + coach review (never a seeded/hash/filename score).
3. Marketing/copy does not claim server-side CV; pose is **client MediaPipe**.

## Key files

- `src/lib/capture/extract-client-pose-frames.ts`
- `src/lib/capture/pose-quality-gates.ts`
- `src/modules/analysis-adapters/production-adapter.ts`
- `src/modules/analysis-adapters/insufficient-data-result.ts`
- `src/lib/rep-analysis/run-analysis-for-capture.ts`
- `src/modules/rep-processing/rep-video-pipeline.ts`
- `src/components/athlete/grade-clip-screen.tsx`
- `src/components/athlete/result-screen.tsx`


## Phase-aware scoring boundary

The current joint-map phase engine is an evidence layer, not a silent scoring rewrite.

- Existing metric formulas continue to consume their current full-clip or fixed-window frame sets.
- Phase events are stored/attached as interpretive context and as the true source of non-scoring temporal interval features.
- Metric evidence nodes cite the capture series as their current source; they do not falsely claim phase events as inputs.
- Before a metric is migrated to phase-aware frames, its event detector must be validated against labeled ground truth and the old/new score behavior must be evaluated on a fixed corpus.
