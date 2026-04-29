# Staging Smoke Results

- Date/time (local): `2026-04-28 23:31 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Deployed app version (`/api/launch/status`): `429a8ad0c659a746c7141e3d0de9ba756c26811b`
- Smoke decision source: `automated smoke + storage verification (manual coach/athlete/RLS matrix not rerun in this update)`

## Bucket Expectation Confirmation

Expected by code and env templates:

- `SUPABASE_REP_VIDEOS_BUCKET=rep-videos`
- `SUPABASE_REP_THUMBNAILS_BUCKET=rep-thumbnails`

Verified in:

- `.env.staging.example`
- `src/lib/supabase/env.ts`
- `src/lib/server/readiness.ts`
- `src/lib/supabase/storage.ts`
- `src/lib/supabase/upload-client.ts`

## Storage Verification (Actual Supabase Project)

Command: `node scripts/verify-storage.mjs` (run with secure local env loaded, secrets not printed)

- Bucket `rep-videos`: exists, private, correct file size limit, probe upload/signed URL/delete pass.
- Bucket `rep-thumbnails`: exists, private, correct file size limit.
- RLS policy RPC (`verify_storage_policies`) not installed in project, so policy-name verification is manual; migration policy set remains unchanged.
- Result: storage infrastructure is present and writable with service role; blocker is **not** missing buckets in this project.

## Smoke + Readiness Rerun

Command: `npm run smoke:staging`

- `/api/health`: `PASS` (200)
- `/api/launch/status`: `PASS` (200)
  - `closedBeta.status`: `ready`
  - `storage.configured`: `true`
  - `expectedBuckets`: `rep-videos`, `rep-thumbnails`
- `/api/internal/readiness`: `PASS` (200) with bearer
  - `overall`: `not_ready`
  - Failing check:
    - `storage_buckets`: reports missing `rep-videos` and `rep-thumbnails`

## Root Cause Found

- The staging environment bucket vars contain escaped newline/quote artifacts, e.g. bucket values resolving as `rep-videos\r\n` / `rep-thumbnails\r\n`.
- Readiness compares bucket IDs literally; these malformed env values produce false negatives even when buckets exist.

## Fix Applied in Code

- Updated `src/lib/supabase/env.ts` to normalize bucket env values by trimming whitespace, stripping wrapping quotes, and removing escaped `\r`/`\n`.
- Added regression coverage in `src/tests/supabase-env.test.ts`.
- Verified tests:
  - `src/tests/supabase-env.test.ts`
  - `src/tests/upload-flow.test.ts`
  - `src/tests/upload-client-boundary.test.ts`

## Redeploy + Post-Deploy Smoke

Redeploy command:

- `vercel deploy --prod --yes`
- Alias confirmation: `https://vanta-beta.vercel.app` updated to new deployment

Post-deploy smoke command:

- `npm run smoke:staging`

Post-deploy smoke results:

- `/api/health`: `PASS` (200)
- `/api/launch/status`: `PASS` (200)
  - `closedBeta.status`: `ready`
  - `storage.configured`: `true`
  - `expectedBuckets`: `rep-videos`, `rep-thumbnails`
  - `appVersion`: still reports `429a8ad0c659a746c7141e3d0de9ba756c26811b`
- `/api/internal/readiness`: `PASS` (200) with bearer
  - `overall`: `degraded`
  - `storage_buckets`: **cleared** (no fail)
  - `fail count`: `0`
  - `warn count`: `7` (analysis heuristic + billing staged + Stripe vars staged + manual storage RLS path verification)

## Final Decision

- **Decision:** `UNVERIFIED`
- **Reason:**
  - Storage blocker is resolved and readiness is now `degraded` (no fails), not `not_ready`.
  - Manual athlete JWT upload-path validation is still required before GO.
- **MVP5:** deferred (unchanged).
