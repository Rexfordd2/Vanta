# Analysis Payload Audit

## Scope Reviewed

- `createRepCaptureAction` and `analyzeRepAction` in `src/app/app/actions.ts`
- `/api/analyze` route in `src/app/api/analyze/route.ts`
- analysis adapters/utilities in `src/modules/analysis-adapters/*` and `src/lib/analysis/*`
- persistence mapping in `src/lib/supabase/repositories/analysis-mapper.ts`
- `rep_analyses.raw_output` and `pose_frames` schema in `supabase/migrations/20260406120000_vanta_initial_schema.sql`

## What Motion Data Exists Today

### Capture + Upload Metadata (`rep_captures.upload_metadata`)

- Persisted today: `source`, `cameraAngle`, `retryOfRepId`, `clipLabel`, `frameRate`, `exerciseType`, `loadInput`.
- Not reliably persisted today by the main flow: pose frame arrays, keypoint tracks, bar path tracks, rep phase/event timelines.
- The code now tolerates optional upstream keys (`poseFrames`, `keypoints`, `barPath`, `repEvents`, `scaleMetersPerUnit`) if present in upload metadata, but these are not guaranteed by current capture code.

### Analysis Request Payload (`/api/analyze`)

- Request schema accepts:
  - `poseFrames[]` with `frameIndex`, `timestampMs`, `landmarks`.
  - `metricObservations[]`.
- `poseFrames` are consumed by `productionHybridAdapter` for rule-based metric extraction.
- The route does not persist raw `poseFrames` to `pose_frames` table today; it only persists analysis outputs to `rep_analyses` via mapper.

### Adapter-Level Extracted Data

- `landmark-extractor` computes deterministic movement metrics from landmarks.
- Adapter outputs: `metricObservations`, `overallConfidence`, and textual `notes`.
- The metrics include quality/output proxies but no canonical per-rep bar-velocity series by default.

### Persisted Analysis Output (`rep_analyses.raw_output`)

- Persisted fields currently include:
  - `notes`, `metricScores`, `exerciseType`
  - from app action flow: `analysisSource`, `structuredMovementData`, `feedbackItems`, `movementScore`, `velocityMetrics`, `loadInput`
  - from API flow (after this pass): `analysisSource`, `structuredMovementData`, `velocityMetrics`
- `structuredMovementData` currently stores placeholders (`keypoints: null`, empty timestamps), not full motion traces.

### Dedicated Motion Table

- `pose_frames` table exists with:
  - `rep_capture_id`, `frame_index`, `timestamp_ms`, `landmarks`, `confidence`
- Repository helper `insertPoseFrames()` exists but is not on the default `createRepCaptureAction`/`analyzeRepAction` path.

## Missing Fields / Gaps

- No guaranteed persisted bar-path coordinate stream in the default capture pipeline.
- No guaranteed persisted keypoint/frame timeline in `raw_output`.
- No guaranteed rep phase/event objects (`concentricStart`, `concentricEnd`, etc.) in persisted payloads.
- No guaranteed spatial scaling metadata (for example `metersPerPixel`) in most flows.
- As a result, physically meaningful m/s velocity is often not directly computable from persisted payload alone.

## Where Data Is Persisted

- `rep_captures.upload_metadata`:
  - capture-side metadata and optional custom upstream keys.
- `rep_analyses.raw_output`:
  - enriched analysis payload + velocity metrics snapshot.
- `pose_frames`:
  - schema available for frame-level pose persistence, but not wired by default path.

## Current Velocity Computation State

- Safe extraction priority implemented:
  1. Bar path points (with meter scale / meter-native coordinates).
  2. Keypoint displacement + timestamps (requires scale).
  3. Rep event timing + displacement.
  4. Explicit heuristic/demo fallback only when source is explicitly marked.
- If data is insufficient: `source: "unavailable"` with warning and null velocity values.
- If confidence is low: velocity is hidden (warning + null values), no invented values.

## Real vs Heuristic vs Demo vs Unavailable (Current Codebase Reality)

- **Real (possible, not guaranteed):**
  - When upstream provides bar-path or keypoint+time+scale data in payload.
- **Heuristic (available):**
  - When explicit heuristic/demo markers exist and metric-level velocity seeds are present.
- **Demo (available):**
  - Mock provider path and explicit demo tagging.
- **Unavailable (common in default production path):**
  - When only score-level outputs exist without sufficient motion traces and/or scaling.

## What Still Requires a True Pose/Object Tracking Model

- Reliable per-rep concentric/eccentric segmentation from raw video.
- Stable bar-path tracking with physical calibration (m/s trustworthy across angles/devices).
- Robust multi-rep fatigue trends from real motion series instead of metric proxies.
- Consistent velocity confidence modeling grounded in vision quality, not only score confidence.
