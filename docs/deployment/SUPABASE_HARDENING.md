# Vanta — Supabase Integration Hardening

> **Status:** Production-hardened as of this document.  
> **Related:** [`ENVIRONMENT.md`](ENVIRONMENT.md) · [`CLOSED_BETA_RUNBOOK.md`](CLOSED_BETA_RUNBOOK.md) · [`../supabase-storage-ops.md`](../supabase-storage-ops.md)

This document explains the Supabase integration surface, what was hardened and why, how to run the smoke test, and what is still blocked by external credentials.

---

## 1. Integration surface map

| Layer | Client used | Auth context | Key files |
|-------|-------------|-------------|-----------|
| Browser auth / session | `getSupabaseBrowserClient()` (anon singleton) | Athlete/coach JWT from cookie | `src/lib/supabase/client.ts` |
| Middleware session refresh | `createSupabaseMiddlewareClient()` | Cookie-based JWT refresh | `src/lib/supabase/ssr.ts`, `src/middleware.ts` |
| Server components / actions | `createSupabaseServerComponentClient()` | Cookie-based user session | `src/lib/supabase/ssr.ts`, `src/app/app/actions.ts` |
| Admin / service role | `getSupabaseAdminClient()` | `SUPABASE_SERVICE_ROLE_KEY` | `src/lib/supabase/admin.ts` |
| Browser storage upload (XHR) | direct XHR to Storage REST API | Bearer token from `session.access_token` | `src/lib/supabase/upload-client.ts` |
| Storage path helpers | shared utilities | — | `src/lib/supabase/storage.ts` |
| Analytics ingest | `getSupabaseAdminClient()` | service role | `src/app/api/events/route.ts` |
| Webhook DB writes | `getSupabaseAdminClient()` | service role | `src/app/api/webhooks/stripe/route.ts` |
| Invite admin calls | `getSupabaseAdminClient()` | service role | `src/app/api/invite/route.ts` |
| Readiness check | `getSupabaseAdminClient()` | service role | `src/lib/server/readiness.ts` |

---

## 2. Required environment variables

### Browser (NEXT_PUBLIC_*)

| Variable | Required for | Missing impact |
|----------|-------------|----------------|
| `NEXT_PUBLIC_SUPABASE_URL` | All Supabase calls | `getRequiredEnv()` throws on first call; auth broken |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | All Supabase calls | Auth and DB queries broken |
| `NEXT_PUBLIC_APP_URL` | Password-reset + invite redirect links | Links point at `localhost:3000` |
| `NEXT_PUBLIC_DEMO_MODE` | Auth gate bypass (must be `"false"`) | Preflight NO-GO if not explicit string |

### Server-only (never NEXT_PUBLIC_)

| Variable | Required for | Missing impact |
|----------|-------------|----------------|
| `SUPABASE_SERVICE_ROLE_KEY` | Analytics ingest, webhooks, invites, readiness checks, storage verification | `POST /api/events` → 503; webhook writes fail; readiness `storage_buckets` check → FAIL |

### Storage defaults (override only if migration used different names)

| Variable | Default | Used by |
|----------|---------|---------|
| `SUPABASE_REP_VIDEOS_BUCKET` | `rep-videos` | `src/lib/supabase/env.ts` |
| `SUPABASE_REP_THUMBNAILS_BUCKET` | `rep-thumbnails` | `src/lib/supabase/env.ts` |

---

## 3. What was hardened

### 3.1 `src/lib/supabase/env.ts` — actionable error messages

`getRequiredEnv()` now throws with the exact Supabase dashboard path to find the missing value:

```
Error: Missing required environment variable: NEXT_PUBLIC_SUPABASE_URL
  → Find it: Supabase dashboard → Project Settings → API → Project URL
  → Full reference: docs/deployment/ENVIRONMENT.md
  → Deployment checklist: docs/deployment/CLOSED_BETA_RUNBOOK.md §1
```

**New export: `assertSupabaseEnv()`**

Call this from a server-side startup point (already wired into root layout via `validateEnv()`):

```typescript
import { assertSupabaseEnv } from "@/lib/supabase/env";
assertSupabaseEnv(); // throws in production if any required var is missing
```

In demo mode it warns instead of throwing. In the browser it only checks `NEXT_PUBLIC_*` vars (service role is never in the browser bundle).

---

### 3.2 `src/lib/env.ts` — server-only var validation

`validateEnv()` now additionally checks `SUPABASE_SERVICE_ROLE_KEY` when running server-side (`typeof window === "undefined"`). The warning message includes the impact and dashboard location for each missing var:

```
[Vanta] Missing env vars (1) — routes that access these features will fail at request time:
  • SUPABASE_SERVICE_ROLE_KEY — POST /api/events → 503, Stripe webhook DB writes fail...
    Find it: Supabase dashboard → Project Settings → API → service_role (SERVER-ONLY)
Full reference: docs/deployment/ENVIRONMENT.md
```

---

### 3.3 `src/lib/supabase/upload-client.ts` — typed `UploadError`

All failures from `uploadRepVideoWithProgress` are now thrown as `UploadError` instances with a typed `code` property. Callers can check `instanceof UploadError` and branch on `err.code`:

```typescript
import { uploadRepVideoWithProgress, UploadError } from "@/lib/supabase/upload-client";

try {
  const { bucket, path } = await uploadRepVideoWithProgress(input, onProgress);
} catch (err) {
  if (err instanceof UploadError) {
    switch (err.code) {
      case "not_authenticated": // redirect to /login
      case "permission_denied": // RLS policy issue — contact support
      case "file_too_large":    // server rejected; trim the clip
      case "network_error":     // connectivity; retry
      case "server_error":      // 5xx from Storage; retry or escalate
    }
  }
}
```

**XHR status → error code mapping:**

| HTTP status | `UploadError.code` | User-facing message |
|------------|-------------------|---------------------|
| 401 | `not_authenticated` | Session expired — sign in again |
| 403 | `permission_denied` | Upload blocked by storage policy |
| 413 | `file_too_large` | File rejected by server — exceeds bucket limit |
| 5xx / other | `server_error` | Storage upload failed (N): `<detail>` |
| No response | `network_error` | Network error — check connection |
| Aborted | `aborted` | Upload was cancelled |

---

### 3.4 `src/components/athlete/demo-screens.tsx` — typed error UI

`AthleteCaptureScreen` now surfaces specific messages for:

| Error state | Shown when |
|-------------|------------|
| `auth_expired` | `UploadError.code === "not_authenticated"` OR `createRepCaptureAction` throws "Not authenticated" (session lost before XHR starts) |
| `permission_denied` | `UploadError.code === "permission_denied"` (RLS INSERT policy blocked the upload) |
| `too_large` | `UploadError.code === "file_too_large"` (now also catches server-side 413, not just the client-side 200 MB check) |

---

### 3.5 `src/lib/server/readiness.ts` — storage bucket check

`GET /api/internal/readiness` now includes a `storage_buckets` check that:
- Calls `admin.storage.listBuckets()` via the service role
- Verifies both `rep-videos` and `rep-thumbnails` are present
- Returns `fail` if either bucket is missing or the service role can't reach storage

This runs in parallel with `checkAnalyticsTable()` so the readiness endpoint latency is unchanged.

The check is intentionally **lightweight** — it does not perform a probe upload. For a full storage round-trip (upload → signed URL → delete), run:
```bash
node scripts/verify-storage.mjs
```

**New check ID:** `storage_buckets` — `fail` level. It will appear in `/api/internal/readiness` JSON and in `npm run preflight:closed-beta` output.

---

### 3.6 `scripts/smoke-test-upload.mjs` — path validation + metadata read-back

Two new phases added to the existing 7-phase smoke test:

**Phase 7 (new): Storage path structure validation**

Asserts that the built path follows the required `{athleteId}/{sessionId}/{repId}/{sanitizedFilename}` convention:
- 4 segments exactly
- Segment 0 = athleteId UUID
- Segment 1 = sessionId UUID
- Segment 2 = repId UUID
- Filename matches `[a-z0-9._-]+` (sanitized)

**Phase 8 (new): `upload_metadata` read-back**

Reads the `rep_captures` row back after INSERT and asserts:
- `upload_metadata.source === "upload"`
- `upload_metadata.cameraAngle === "side"`
- `upload_metadata.smokeTest === true` (smoke-test marker)
- `movement_id` column persisted correctly
- `camera_angle` column persisted correctly

**Bucket config check (enhanced Phase 1):**

Also verifies `file_size_limit === 157,286,400` (150 MiB) on `rep-videos`, matching the migration.

---

## 4. Running the smoke test

### Prerequisites

```powershell
# Set in your operator shell (same values as Vercel)
$env:NEXT_PUBLIC_SUPABASE_URL  = "https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE_KEY"
```

Or load from `.env.local`:
```bash
npx dotenv -e .env.local -- node scripts/smoke-test-upload.mjs
```

### What it proves (service-role path)

- `sessions` INSERT and read-back
- `rep_captures` INSERT with `status=queued`
- Storage upload to `rep-videos` bucket with a minimal MP4 fixture
- Signed URL generation for the uploaded object
- `rep_captures` UPDATE: `video_path`, `storage_bucket`, `status=processing`
- `rep_captures` UPDATE: `status=completed`
- Storage path structure follows `{athleteId}/{sessionId}/{repId}/{filename}` convention
- `upload_metadata` fields persisted correctly
- `rep-videos` bucket exists, is private, has correct `file_size_limit`
- Full cleanup (storage object + DB rows deleted)

### What it does NOT prove

| Gap | How to fill it |
|-----|---------------|
| RLS INSERT policy works for a real athlete JWT | Manual browser test: sign in as athlete → `/app/capture` → upload a real video clip → confirm `rep_captures.video_path` is set in Supabase dashboard. See `SHIP_CHECKLIST.md §4.2 / §10.1`. |
| XHR `uploadRepVideoWithProgress` path | Same manual browser test — the smoke test uses the service role directly, bypassing the XHR + JWT path. |
| Signed URL is fetchable by the browser | After the manual athlete upload, attempt to load the signed URL in a browser tab. |
| `auth_expired` / `permission_denied` UI states | Sign out, then try to upload — the capture screen should show "Your session expired. Refresh and sign in again." Test the 403 path by temporarily removing the RLS INSERT policy in Supabase dashboard. |

### Expected output (all pass)

```
Vanta — B-02 Upload Flow Smoke Test
...
── 7. Storage path structure validation ──────────────────────────────────
  ✅  [PATH] Path has exactly 4 segments
  ✅  [PATH] Segment 0 = athleteId
  ✅  [PATH] Segment 1 = sessionId
  ✅  [PATH] Segment 2 = repId
  ✅  [PATH] Filename is sanitized (lowercase, safe chars) — smoke-test-2026.mp4

── 8. upload_metadata — read-back after INSERT ──────────────────────────
  ✅  [META] upload_metadata.source = upload
  ✅  [META] upload_metadata.cameraAngle = side
  ✅  [META] upload_metadata.smokeTest = true (smoke-test marker present)
  ✅  [META] movement_id persisted correctly
  ✅  [META] camera_angle column persisted correctly
...
────────────────────────────────────────────────────────────────────────
Passed  : N
Failed  : 0
✓  Smoke test PASSED. B-02 upload flow is operational end-to-end.
```

---

## 5. What is blocked by external credentials

The following items **cannot be completed** until real Supabase credentials are in place. They are not blocked by code.

| Item | Blocked by | How to unblock |
|------|-----------|----------------|
| Run `scripts/smoke-test-upload.mjs` | `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` | Set in operator shell or `.env.local` |
| Run `scripts/verify-storage.mjs` | Same as above | Same |
| Storage bucket readiness check passes | `SUPABASE_SERVICE_ROLE_KEY` set in Vercel + buckets created via migration | Apply `20260406120000_vanta_initial_schema.sql`, set key in Vercel, redeploy |
| RLS policy verification | Supabase project with migrations applied | Apply all 3 migrations in order (see `CLOSED_BETA_RUNBOOK.md §5`) |
| Athlete upload end-to-end (XHR + JWT) | Real Supabase project + live deployment URL + athlete account | Requires `LAUNCH_BASE_URL` → run manual browser test per `SHIP_CHECKLIST.md §4.2` |
| `npm run preflight:closed-beta` exits 0 | `LAUNCH_BASE_URL` + Supabase shell vars + live deployment | See `CLOSED_BETA_RUNBOOK.md §9` |

---

## 6. Storage path convention

All rep video objects are stored at:

```
{SUPABASE_REP_VIDEOS_BUCKET}/{athleteId}/{sessionId}/{repCaptureId}/{sanitizedFilename}
```

Where `sanitizedFilename` = `filename.replace(/[^a-zA-Z0-9._-]/g, "-").toLowerCase()`.

Example:
```
rep-videos/c4a7d0b2-.../9f2e3a1c-.../b8d5f6e9-.../first-step-side-2026.mp4
```

This path structure is:
- **RLS-enforceable**: the `rep_videos_insert` policy can check `(storage.foldername(name))[1] = auth.uid()`
- **Deterministic**: built by `buildRepVideoPath()` in `src/lib/supabase/storage.ts` and replicated in `scripts/smoke-test-upload.mjs`
- **Validated by the smoke test**: Phase 7 asserts all 4 segments and filename sanitization

---

## 7. Readiness endpoint check IDs

After this hardening pass, `GET /api/internal/readiness` returns these check IDs:

| ID | Level | What it checks |
|----|-------|---------------|
| `supabase_public_env` | fail | `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` present |
| `supabase_service_role` | fail | `SUPABASE_SERVICE_ROLE_KEY` present |
| `next_public_app_url` | warn | `NEXT_PUBLIC_APP_URL` present and parseable |
| `storage_buckets` | fail | `rep-videos` + `rep-thumbnails` buckets reachable via service role (**new**) |
| `analytics_table` | fail | `analytics_events` table reachable via service role |
| `stripe_secret_key` | fail | `STRIPE_SECRET_KEY` present |
| `stripe_price_id` | fail | `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` present |
| `stripe_webhook_secret` | fail | `STRIPE_WEBHOOK_SECRET` present |
| `stripe_publishable_key` | warn | `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` present |
| `analytics_endpoint` | warn | `NEXT_PUBLIC_ANALYTICS_ENDPOINT` present |

Stripe and analytics checks are `warn` level in preflight (not launch-blocking for §A). `storage_buckets` and `analytics_table` are `fail` level.
