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
       samples ≤ ~6 fps, max 72 frames, rejects > 90s clips
       quality gates: no person / multi-person / low visibility / timeout
  → uploadRepPoseSidecarFromClient (JSON LandmarkFrame[] sidecar)
  → triggerRepAnalysisFromCaptureAction
  → runRepVideoPipelineWithClient
       load pose: override → pose_frames DB → storage sidecar
  → runAnalysisForCaptureId
       orchestrateAnalysis → productionHybridAdapter
         LandmarkFrame[] → extractMetricsFromFrames → MetricObservation[]
         → scoreRep → confidenceRating
       OR insufficient-data (score 0, empty metrics, requiresReview)
  → writeRepAnalysis (rep_analyses + metric_scores / faults / cues)
  → /app/processing/[repId] → /app/result/[repId]
```

**Outputs when automation succeeds**

- `LandmarkFrame[]` from client MediaPipe (not server CV)
- Rule-engine `MetricObservation[]` + `MovementScoringResult`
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
| `clip_too_long` | Duration > 90s |
| `no_person` | No pose on sampled frames |
| `multiple_people` | Second pose on ≥25% of samples |
| `low_visibility` | Mean landmark visibility < 0.35 |
| `insufficient_frames` | < `MIN_FRAMES_REQUIRED` (5) |
| Server missing sidecar | Same insufficient-data adapter |

`manualReviewFallback` **does not invent scores of 50**. It returns the same insufficient-data shape.

Demo mode (`NEXT_PUBLIC_DEMO_MODE=true`) may use `mockAnalysisEngine` (seeded). That path is never used for production uploads.

## Live camera

| Flag | Env | Default |
|------|-----|---------|
| `FLAGS.liveCamera` | `NEXT_PUBLIC_ENABLE_LIVE_CAMERA` | **false** |

Live record UI is hidden unless the flag is on. When enabled, MediaRecorder → File → **same upload/analysis path**. Live overlay pose is readiness UX only; grading uses post-record extraction.

Restore only after verifying: stable callbacks/refs, one detection loop, full cleanup (RAF/intervals/streams/workers/model), throttled React updates, MIME via `MediaRecorder.isTypeSupported`.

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
