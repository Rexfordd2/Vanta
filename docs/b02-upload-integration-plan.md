# B-02 Upload Integration Plan

**Date:** 2026-04-07  
**Goal:** Wire the athlete capture/upload flow to real Supabase Storage + real rep/session creation + real processing handoff.  
**Scope:** Phase 1 movements only — `first_step_acceleration`, `sprint_mechanics`, `basic_jump_takeoff`, `landing_mechanics`.

---

## 1. Files Audited

| File | Role |
|---|---|
| `src/app/app/capture/page.tsx` | Thin RSC wrapper around `AthleteCaptureScreen` |
| `src/app/app/processing/[repId]/page.tsx` | Thin RSC wrapper around `AthleteProcessingScreen` |
| `src/app/app/result/[repId]/page.tsx` | Thin RSC wrapper around `AthleteRepResultScreen` |
| `src/app/app/session/[sessionId]/page.tsx` | Thin RSC wrapper around `AthleteSessionSummaryScreen` |
| `src/app/app/compare/[repId]/page.tsx` | Thin RSC wrapper around `AthleteCompareScreen` |
| `src/app/app/actions.ts` | All production server actions: `loadAthleteStateAction`, `startSessionAction`, `submitRepAction`, `finishSessionAction` |
| `src/components/athlete/demo-screens.tsx` | All athlete screens, the `useDemoAthlete` hook, and `AthleteCaptureScreen.handleSubmit` |
| `src/lib/supabase/storage.ts` | `uploadRepVideo`, `uploadRepThumbnail`, signed URL helpers, `buildRepVideoPath` |
| `src/lib/supabase/repositories/sessions.ts` | `createSession`, `createRepCapture`, `writeRepAnalysis`, `updateRepCapture` |
| `src/lib/supabase/repositories/athlete-state-reader.ts` | `readAthleteStateFromDb` — maps `rep_captures` + `rep_analyses` → `DemoAthleteState` |
| `src/lib/supabase/client.ts` | Browser Supabase client singleton (`getSupabaseBrowserClient`) |
| `src/lib/supabase/env.ts` | `getRepVideosBucket()` / `getRepThumbnailsBucket()` — default `rep-videos` / `rep-thumbnails` |
| `src/lib/supabase/database.types.ts` | Generated `Database` types; `rep_captures` row has `video_path`, `storage_bucket`, `thumbnail_path`, `thumbnail_bucket` |
| `src/lib/demo-athlete-session.ts` | `DemoAthleteState`, `submitDemoRep`, `loadDemoAthleteState` — localStorage-only demo layer |
| `supabase/migrations/20260406120000_vanta_initial_schema.sql` | `rep_captures` DDL, `rep-videos` / `rep-thumbnails` buckets, RLS storage policies |

---

## 2. Current Flow Trace

### 2a. What happens today when a user submits a rep (`FLAGS.demoMode = false`)

```
AthleteCaptureScreen.handleSubmit(source: "upload" | "record")
  │
  ├─ [file input onChange fires with source="upload"]
  │   fileInputRef.current.files[0] is NEVER read — the File is silently dropped.
  │
  ├─ startRealSession(movementId)
  │     └─ startSessionAction(movementId)   [server action]
  │           └─ createSession(supabase, { athlete_id, movement_id, status: "active", ... })
  │                 → inserts into `sessions`, returns session.id
  │
  ├─ submitRealRep(sessionId, movementId, source, cameraAngle, retryOfRepId)
  │     └─ submitRepAction({ sessionId, movementId, source, cameraAngle, retryOfRepId })
  │           ├─ createRepCapture(supabase, { session_id, athlete_id, movement_id,
  │           │     camera_angle, analysis_status: "processing",
  │           │     upload_metadata: { source, cameraAngle, retryOfRepId }
  │           │     ──── video_path: NOT SET ────
  │           │     ──── storage_bucket: NOT SET ─── })
  │           │
  │           ├─ orchestrateAnalysis({ repId, movementId, cameraAngle, previousResults })
  │           │     ← runs seeded/random scoring with NO video bytes, NO pose frames
  │           │
  │           ├─ writeRepAnalysis(supabase, payload)
  │           │     → inserts into `rep_analyses`, `metric_scores`, `detected_faults`,
  │           │       `recommended_cues`
  │           │
  │           └─ returns { repCaptureId, repAnalysisId, totalScore, ... }
  │
  ├─ loadAthleteStateAction()  [refresh state from DB]
  │
  └─ router.push(`/app/processing/${result.repCaptureId}`)
```

**Gap:** The `File` object is obtained by the file input but never extracted. `video_path` and `storage_bucket` on `rep_captures` are never populated. `uploadRepVideo` in `storage.ts` is never called.

### 2b. What the processing page expects today

`AthleteProcessingScreen` at `/app/processing/[repId]`:

1. Reads `repId` from URL params.
2. Calls `getRepRecord(state, repId)` — finds the rep in `useDemoAthlete().state`.
3. If rep is found: shows a 2.2 s spinner then **immediately redirects** to `/app/result/${rep.repId}`.
4. If rep is not found (state not yet hydrated): shows loading skeleton.

**Key insight:** The processing page is a **UX shim only**. Analysis is already complete before the redirect arrives — `submitRepAction` runs analysis synchronously on the server before returning. The processing page has no polling or async handoff. The rep must already exist in `state` (i.e., `loadAthleteStateAction` must have returned it) when the page mounts.

**Current real-mode gap on processing page:** After `submitRepAction` returns, `submitRealRep` calls `loadAthleteStateAction()` which reads from Supabase. Because `writeRepAnalysis` already ran, the rep row exists and the state refresh works. The processing screen then finds the rep and redirects after 2.2 s. **This part already works correctly end-to-end** once session/rep creation is wired.

---

## 3. What Needs to Change (Implementation Plan)

The gap is entirely in **the upload step**: the `File` object must be extracted, uploaded to Supabase Storage, and its path stored on the `rep_captures` row. Everything else (session creation, rep row creation, analysis, processing redirect) is already wired.

### 3a. Architectural decision: when to upload relative to row creation

Because `uploadRepVideo` requires `{ athleteId, sessionId, repId, filename }` for the path, and `repId` is the `rep_captures.id` (a UUID generated by Postgres), we need to either:

- **Option A (recommended):** Split `submitRepAction` into two server actions — `createRepCaptureAction` (insert row, return `repCaptureId`) then `analyzeRepAction` (run analysis, update row). Client uploads between the two calls using `repCaptureId` as the path component.
- **Option B:** Generate a client-side UUID before the DB insert and pass it as the row ID. Requires altering the insert to use a caller-supplied UUID. Works but leaks IDs to the client earlier.
- **Option C:** Upload to a temporary path (`{athleteId}/pending/{uuid}/{filename}`), then rename/move after creating the row. Supabase Storage has no server-side move operation without a service-role key.

**Option A is recommended.** It keeps authentication server-side, avoids any reliance on client-generated IDs for DB rows, and splits responsibilities cleanly.

### 3b. New server action: `createRepCaptureAction`

**Location:** `src/app/app/actions.ts`

**Purpose:** Creates the `rep_captures` row in `queued` status and returns enough info for the client to construct the storage path.

```typescript
export interface CreateRepCaptureInput {
  sessionId: string;
  movementId: MovementId;
  source: "record" | "upload";
  cameraAngle: AnalysisCameraAngle;
  retryOfRepId?: string | null;
  clipLabel?: string | null;
}

export interface CreateRepCaptureResult {
  repCaptureId: string;
  athleteId: string;
}

export async function createRepCaptureAction(
  input: CreateRepCaptureInput
): Promise<CreateRepCaptureResult>
```

Internally calls `createRepCapture(supabase, { ..., analysis_status: "queued" })` and returns `{ repCaptureId: capture.id, athleteId: user.id }`.

### 3c. New server action: `analyzeRepAction`

**Location:** `src/app/app/actions.ts`

**Purpose:** Receives a `repCaptureId` (already inserted) plus optional storage coordinates, updates the row's `video_path`/`storage_bucket`, runs `orchestrateAnalysis`, persists the result, and returns the same `SubmitRepResult` shape as `submitRepAction`.

```typescript
export interface AnalyzeRepInput {
  repCaptureId: string;
  sessionId: string;
  movementId: MovementId;
  source: "record" | "upload";
  cameraAngle: AnalysisCameraAngle;
  retryOfRepId?: string | null;
  videoPath?: string | null;
  storageBucket?: string | null;
}

export async function analyzeRepAction(
  input: AnalyzeRepInput
): Promise<SubmitRepResult>
```

Internally: updates `rep_captures` with `{ analysis_status: "processing", video_path, storage_bucket }`, then runs the existing analysis pipeline (same logic as the second half of `submitRepAction`).

### 3d. Preserve `submitRepAction` for non-file reps

Keep `submitRepAction` as-is. It handles the "record" source path where no file is available (no `MediaRecorder` is wired yet — out of Phase 1 scope). It also serves as the fallback if no file is selected in the upload path. Extend its `SubmitRepInput` to optionally accept `videoPath` / `storageBucket` so the row can be created with those fields in a single call if desired later.

### 3e. New client utility: `uploadRepVideoFromClient`

**Location:** `src/lib/supabase/upload-client.ts` (new, browser-only)

**Purpose:** Wraps `getSupabaseBrowserClient` + `uploadRepVideo` into a single function callable from React components.

```typescript
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { uploadRepVideo } from "@/lib/supabase/storage";

export async function uploadRepVideoFromClient(params: {
  athleteId: string;
  sessionId: string;
  repCaptureId: string;
  file: File;
}): Promise<{ bucket: string; path: string }>
```

Accepts `File`, infers `contentType` from `file.type`, builds the path as `{athleteId}/{sessionId}/{repCaptureId}/{sanitizedFilename}`, and calls `uploadRepVideo`.

### 3f. Modify `AthleteCaptureScreen.handleSubmit` (real path only)

**Location:** `src/components/athlete/demo-screens.tsx`, `handleSubmit` function (lines 596–651)

The real-mode block (`// Real path: server actions → Supabase`, lines 631–650) needs to be updated. Demo-mode block is untouched.

**New real-mode sequence for source = "upload":**

```
1. Extract file from fileInputRef:
   const file = fileInputRef.current?.files?.[0] ?? null;

2. Ensure/create session (existing logic, unchanged):
   let sessionId = state.currentSessionId ?? ...;
   if (!openSession) sessionId = await startRealSession(movementId);

3. Create rep_captures row (new action):
   const { repCaptureId, athleteId } = await createRepCaptureAction({
     sessionId, movementId, source, cameraAngle, retryOfRepId
   });

4. Upload file (if present):
   let videoPath: string | null = null;
   let storageBucket: string | null = null;
   if (file) {
     const upload = await uploadRepVideoFromClient({
       athleteId, sessionId, repCaptureId, file
     });
     videoPath = upload.path;
     storageBucket = upload.bucket;
   }

5. Run analysis (new action):
   const result = await analyzeRepAction({
     repCaptureId, sessionId, movementId, source, cameraAngle,
     retryOfRepId, videoPath, storageBucket
   });

6. Refresh state + redirect (existing logic, unchanged):
   const refreshed = await loadAthleteStateAction();
   if (refreshed) setState(refreshed);
   router.push(`/app/processing/${repCaptureId}`);
```

**For source = "record":** Call `submitRepAction` as today (no upload). No change.

### 3g. Update `submitRealRep` in `useDemoAthlete`

`submitRealRep` currently wraps `submitRepAction`. Since the upload-path now uses `createRepCaptureAction` + `analyzeRepAction` directly from `handleSubmit`, `submitRealRep` is no longer called for the upload path. For the record path it stays as-is. No API signature change needed.

Alternatively: move all logic into `handleSubmit` directly (both paths) and remove `submitRealRep`. Either approach is fine.

### 3h. Update `rep_captures` insert in `createRepCaptureAction` / `analyzeRepAction`

The `rep_captures` table already has:
- `video_path text`
- `storage_bucket text`
- `thumbnail_path text`
- `thumbnail_bucket text`

`createRepCaptureAction` inserts with `analysis_status: "queued"`, leaving `video_path` null.  
`analyzeRepAction` calls `updateRepCapture(supabase, repCaptureId, { video_path, storage_bucket, analysis_status: "processing" })` before running analysis, then a second update sets `analysis_status: "completed"` (or `"published"` / `"needs_review"`).

No schema changes needed.

---

## 4. File Change Summary

| File | Change |
|---|---|
| `src/app/app/actions.ts` | Add `createRepCaptureAction`, add `analyzeRepAction`. Optionally add `videoPath`/`storageBucket` to `SubmitRepInput` for parity. `submitRepAction` stays. |
| `src/lib/supabase/upload-client.ts` | **New file.** Browser-side wrapper for `uploadRepVideo`. |
| `src/components/athlete/demo-screens.tsx` | Modify real-mode block of `handleSubmit` only. Demo block untouched. File input `onChange` must extract `file` before calling `handleSubmit`. |

No route changes. No schema migrations. No new npm dependencies.

---

## 5. Processing Page — No Change Required

`AthleteProcessingScreen` already works correctly with the real pipeline:

1. After `analyzeRepAction` completes, the rep row + analysis rows exist in Supabase.
2. `loadAthleteStateAction()` (called in `handleSubmit` after analysis) reads those rows and updates `state`.
3. The processing page mounts, calls `getRepRecord(state, repId)`, finds the rep, waits 2.2 s, redirects to `/app/result/${repId}`.

The 2.2 s "processing" UX shim intentionally decouples analysis latency from UI feedback. The current synchronous analysis in `orchestrateAnalysis` completes in milliseconds. When real video-based analysis is introduced (Phase 2), the processing page would need to poll `rep_captures.analysis_status`; that is out of scope here.

---

## 6. Demo Mode Isolation — Confirmed

The demo path in `handleSubmit` (lines 599–628) calls `submitDemoRep` + `persist` and returns early with `return;` before any server action is touched. No changes are made to the demo path. `FLAGS.demoMode` guard is already in place at the top of the real block.

---

## 7. Assumptions and Missing Pieces

| # | Item | Status |
|---|---|---|
| 1 | `rep-videos` bucket exists and RLS policies are deployed via the existing migration | Assumed — migration file confirms both; verify against the Supabase project before testing |
| 2 | Auth session is available in the browser when `handleSubmit` fires | Expected — the `app/app/` layout enforces authentication |
| 3 | `getSupabaseBrowserClient()` can call `storage.from(...).upload` with the user's session token | Expected — the anon key + JWT from `auth.getSession()` satisfies the RLS policy `storage_path_athlete_id(name) = auth.uid()` |
| 4 | `orchestrateAnalysis` does not use `video_path` today (Phase 1 uses seeded scoring) | Confirmed — `orchestrateAnalysis` takes `{ repId, movementId, cameraAngle, previousResults }` and ignores storage paths |
| 5 | File size limits — Supabase Storage default is 50 MB per object | Unverified; may need `supabase.storage.from(bucket).update(...)` config or client-side pre-upload validation |
| 6 | `MediaRecorder` / record path wiring | Out of scope for B-02; "record" source continues to call `submitRepAction` without a file |
| 7 | Error handling if upload succeeds but `analyzeRepAction` fails | `video_path` is stored but `analysis_status` stays `"queued"`. Needs a cleanup/retry path — deferred to a future ticket |
| 8 | `thumbnail_path` / `thumbnail_bucket` population | Out of scope for B-02; can be added alongside `video_path` in a later pass |
| 9 | `updateRepCapture` function exists in `repositories/sessions.ts` | Confirmed (lines 90–103) — already exported, can be called inside `analyzeRepAction` |

---

## 8. Execution Order

1. **Add `createRepCaptureAction`** to `src/app/app/actions.ts` — inserts the row, returns `repCaptureId` + `athleteId`.
2. **Add `analyzeRepAction`** to `src/app/app/actions.ts` — updates the row with storage coords, runs analysis, returns result.
3. **Create `src/lib/supabase/upload-client.ts`** — browser-side `uploadRepVideoFromClient`.
4. **Modify `handleSubmit`** real-mode block in `demo-screens.tsx` — extract file, wire the three-step sequence.
5. **Manual smoke test** in dev with `NEXT_PUBLIC_DEMO_MODE=false`: select a file → submit → verify `rep_captures.video_path` is set → confirm redirect lands on processing → confirm result page shows score.
