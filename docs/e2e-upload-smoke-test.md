# E2E Upload Smoke Test — B-02

**Status: FAILED — Missing Supabase project credentials**  
**Run date:** 2026-04-08  
**Tester:** Engineering (automated script)  
**Demo mode:** OFF (constraint respected)  
**Faked result:** NO (constraint respected)

---

## 1. Purpose

Verify the B-02 three-phase upload flow end-to-end against a **real Supabase project**:

1. Session bootstrap — `INSERT` into `sessions`
2. Rep creation — `INSERT` into `rep_captures` with `analysis_status = "queued"`
3. Storage upload — `PUT` a real video file to the `rep-videos` bucket
4. Processing handoff — `UPDATE` rep with `video_path` + `analysis_status = "processing"`
5. Analysis completion — `UPDATE` rep with `analysis_status = "completed"`
6. Processing route load — confirm the row is queryable by `athlete_id`

---

## 2. Environment

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | **NOT SET** |
| `SUPABASE_SERVICE_ROLE_KEY` | **NOT SET** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **NOT SET** |
| `NEXT_PUBLIC_DEMO_MODE` | NOT SET (defaults to false) |
| `.env.local` file | **Does not exist** |
| Supabase project | **No live project connected** |
| Migrations applied | **NOT APPLIED** (no target project) |

No `.env.local` was found in `c:\Users\13109\Desktop\Vanta\`. The system environment
contains no Supabase variables. There is no connected Supabase project.

---

## 3. Scripts Executed

### 3a. `node scripts/verify-storage.mjs`

```
Vanta — Supabase Storage verification
URL  : (not set)
Key  : (not set)

FATAL: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.
Exit code: 1
```

### 3b. `node scripts/smoke-test-upload.mjs`

```
Vanta — B-02 Upload Flow Smoke Test
Started : 2026-04-08T00:41:28.069Z
URL     : (not set)
Svc Key : (not set)
Bucket  : rep-videos

── 0. Pre-flight — environment ───────────────────────────────
  ❌  [ENV] NEXT_PUBLIC_SUPABASE_URL is set — MISSING — cannot connect to Supabase
  ❌  [ENV] SUPABASE_SERVICE_ROLE_KEY is set — MISSING — cannot authenticate

FATAL: Required env vars missing. Cannot proceed with smoke test.
Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, then re-run.

────────────────────────────────────────────────────────────────
Passed  : 0
Failed  : 2
Finished: 2026-04-08T00:41:28.073Z
⚠  Smoke test FAILED. See ❌ lines above for failure points.
Exit code: 1
```

---

## 4. Exact Failure Point

**Stage:** Pre-flight environment check (Phase 0)  
**Cause:** `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are not set  
**Category:** Missing credentials — no live Supabase project connected

The test did not progress to any of the upload phases. Zero DB inserts were attempted.
Zero Storage API calls were made. This is not a bucket policy issue, an auth/session
issue, a file handling bug, or a processing handoff issue — it is a pure ops gap.

---

## 5. Failure Classification

| Category | Status |
|----------|--------|
| Bucket missing | Cannot determine — no project connected |
| Policy issue | Cannot determine — migrations not applied |
| Auth/session issue | Cannot determine — no credentials |
| File handling bug | Not reached |
| Processing handoff issue | Not reached |
| **Missing credentials / no project** | ✅ **This is the blocker** |

---

## 6. What Would Happen If Credentials Were Set

The `scripts/smoke-test-upload.mjs` script was written to exercise the full flow
using the service role key. Once credentials are available, it will:

1. **Phase 1 — Session bootstrap**
   - `INSERT INTO sessions (id, athlete_id, movement_id, status, source, started_at)`
   - Failure mode: migration not applied → table does not exist

2. **Phase 2 — Rep creation**
   - `INSERT INTO rep_captures (..., analysis_status = "queued")`
   - Failure mode: missing `rep_captures` table or schema mismatch

3. **Phase 3 — Storage upload**
   - `PUT` a 28-byte minimal valid MP4 to `rep-videos/{athleteId}/{sessionId}/{repId}/smoke-test-2026.mp4`
   - Failure mode: bucket does not exist (migration not applied); MIME type rejection

4. **Phase 4 — Processing handoff**
   - `UPDATE rep_captures SET video_path = ..., analysis_status = "processing"`
   - Failure mode: column missing from schema

5. **Phase 5 — Analysis completion**
   - `UPDATE rep_captures SET analysis_status = "completed"`

6. **Phase 6 — Processing page query**
   - `SELECT * FROM rep_captures WHERE id = ... AND athlete_id = ...`

7. **Cleanup** — delete all test rows + storage object

---

## 7. What Needs to Happen Before the Smoke Test Can Pass

| Step | Action | Owner |
|------|--------|-------|
| 1 | Create a Supabase project at [supabase.com](https://supabase.com) | Dev/Ops |
| 2 | Apply `supabase/migrations/20260406120000_vanta_initial_schema.sql` via SQL editor | Dev/Ops |
| 3 | Apply `supabase/migrations/20260407130000_analytics_events.sql` | Dev/Ops |
| 4 | Apply `supabase/migrations/20260407150000_storage_delete_policies.sql` | Dev/Ops |
| 5 | Create `.env.local` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Dev/Ops |
| 6 | Re-run `node scripts/verify-storage.mjs` — must exit 0 | Dev/Ops |
| 7 | Re-run `node scripts/smoke-test-upload.mjs` — must exit 0 | Dev/Ops |
| 8 | Manual browser test: log in as test athlete → `/app/capture` → upload `.mp4` → confirm `rep_captures.video_path` is set | QA |

---

## 8. Evidence Captured (This Run)

| Field | Value |
|-------|-------|
| Bucket/path used | N/A — no upload attempted |
| Rep ID created | N/A |
| Session ID created | N/A |
| Status transition observed | N/A |
| Error | `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` not set |
| Script exit code | 1 |
| verify-storage.mjs exit code | 1 |

---

## 9. B-02 Blocker Resolution Status

**B-02 cannot be marked resolved.**

The code layer is complete (Phase 1–3 server actions, XHR upload client, processing
page, 22 unit tests). The ops layer is **not deployed**:

- No live Supabase project exists for this repo
- No migrations have been applied
- `rep-videos` and `rep-thumbnails` buckets do not exist
- RLS policies are not active
- No real upload has ever occurred to a Supabase Storage bucket from this codebase

B-02 will remain `🟡 Fast-follow — Code complete; needs ops deployment + E2E smoke test`
until all 8 steps in §7 above are completed and the smoke test script exits 0.

---

## 10. Re-running the Smoke Test

Once a Supabase project is connected and `.env.local` is populated:

```bash
# Option A: dotenv-cli (recommended)
npx dotenv -e .env.local -- node scripts/smoke-test-upload.mjs

# Option B: PowerShell inline
$env:NEXT_PUBLIC_SUPABASE_URL="https://xxx.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
node scripts/smoke-test-upload.mjs

# Also run the storage verification script
npx dotenv -e .env.local -- node scripts/verify-storage.mjs
```

Expected output on success:
```
✓  Smoke test PASSED. B-02 upload flow is operational end-to-end.
Exit code: 0
```

Update this document with the passing output and mark B-02 resolved.
