# Supabase Storage — Ops Reference

**Scope:** B-02 upload flow — `rep-videos` and `rep-thumbnails` buckets  
**Last updated:** 2026-04-07

---

## 1. Required Buckets

| Bucket ID | Public | File size limit | Allowed MIME types |
|-----------|--------|----------------|--------------------|
| `rep-videos` | ❌ No | 150 MiB (157,286,400 bytes) | `video/mp4`, `video/quicktime`, `video/webm` |
| `rep-thumbnails` | ❌ No | 10 MiB (10,485,760 bytes) | `image/jpeg`, `image/png`, `image/webp` |

Both buckets are **private**. Objects are never served via a public URL. All client-side
access goes through signed URLs (15-minute TTL by default) generated server-side.

---

## 2. Expected Storage Object Paths

All paths are prefixed by `{athleteId}` so the RLS helper `storage_path_athlete_id(name)`
can enforce per-user isolation at the policy layer.

### rep-videos bucket

```
rep-videos/
  {athleteId}/
    {sessionId}/
      {repCaptureId}/
        {sanitized-filename}.mp4
```

Example:
```
rep-videos/
  a1b2c3d4-e5f6-7890-abcd-ef1234567890/
    s9s8s7s6-a5b4-c3d2-e1f0-123456789012/
      r1r2r3r4-b5c6-d7e8-f9a0-abcdef012345/
        first-step-2026-04-07.mp4
```

### rep-thumbnails bucket

```
rep-thumbnails/
  {athleteId}/
    {sessionId}/
      {repCaptureId}/
        thumbnail/
          {sanitized-filename}.jpg
```

### Path construction (code reference)

`src/lib/supabase/storage.ts` — `buildRepVideoPath()` and `buildRepThumbnailPath()`  
`src/lib/supabase/upload-client.ts` — `uploadRepVideoWithProgress()` (XHR path)

---

## 3. RLS Policies

All policies are defined in `supabase/migrations/20260406120000_vanta_initial_schema.sql`
(lines 1163–1253) with DELETE policies added in `20260407150000_storage_delete_policies.sql`.

The policies rely on the helper function `public.storage_path_athlete_id(object_name text)`
which extracts the first path segment as a UUID. This function is defined in the initial
migration (line 93).

| Policy name | Operation | Who can act |
|-------------|-----------|-------------|
| `rep_videos_read` | SELECT | Athlete (own files) or assigned coach |
| `rep_videos_insert` | INSERT | Athlete (own path) or assigned coach |
| `rep_videos_update` | UPDATE | Athlete (own files) or assigned coach |
| `rep_videos_delete` | DELETE | Athlete (own files) or assigned coach |
| `rep_thumbnails_read` | SELECT | Athlete (own files) or assigned coach |
| `rep_thumbnails_insert` | INSERT | Athlete (own path) or assigned coach |
| `rep_thumbnails_update` | UPDATE | Athlete (own files) or assigned coach |
| `rep_thumbnails_delete` | DELETE | Athlete (own files) or assigned coach |

**Identity check logic:**  
`storage_path_athlete_id(name) = auth.uid()` — the path's first UUID segment must match the
authenticated user's ID, OR `public.is_assigned_athlete(...)` must return true (coach access).

**Service role** bypasses all RLS policies and can read/write/delete any object. Use the
service role only in server-side routes (`SUPABASE_SERVICE_ROLE_KEY` — never expose
client-side).

---

## 4. How Bucket Creation is Managed

**Method: SQL migration — `INSERT INTO storage.buckets`**

Bucket creation is handled by `supabase/migrations/20260406120000_vanta_initial_schema.sql`
at lines 1141–1161 via:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('rep-videos', 'rep-videos', false, 157286400, array['video/mp4', ...]),
  ('rep-thumbnails', 'rep-thumbnails', false, 10485760, array['image/jpeg', ...])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
```

The `ON CONFLICT DO UPDATE` makes this **idempotent** — safe to re-run if the migration
is applied more than once.

**Not used:**
- The Supabase dashboard bucket creation UI (bypassed entirely; managed as code)
- A seed script (buckets are structural config, not demo data)
- The Supabase Management API directly

---

## 5. Deployment — Applying to a Live Supabase Project

There is **no `supabase/config.toml`** in this repository. The migrations must be applied
via the Supabase SQL editor or `supabase db push` with an explicit database URL.

### Option A — Supabase Dashboard SQL editor (recommended for first deploy)

1. Open the Supabase dashboard → your project → **SQL editor**
2. Create a new query
3. Paste the full contents of:
   - `supabase/migrations/20260406120000_vanta_initial_schema.sql`
4. Click **Run** — verify it completes without errors
5. Paste the contents of:
   - `supabase/migrations/20260407130000_analytics_events.sql`
6. Run
7. Paste the contents of:
   - `supabase/migrations/20260407150000_storage_delete_policies.sql`
8. Run

> **Order matters.** The initial schema must run before the analytics migration and before
> the delete policies migration, because the delete migration references `storage.objects`
> policies that only exist after the Storage extension is confirmed active.

### Option B — supabase CLI with direct DB URL

```bash
# Install supabase CLI if not present
npm install -g supabase

# Push migrations in order using the direct Postgres URL from your project dashboard
# (Settings → Database → Connection string → URI)
supabase db push \
  --db-url "postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"
```

> The CLI will apply all unapplied migrations in filename-timestamp order automatically.
> Requires the Postgres direct connection (port 5432), not the pooler (port 6543).

### Option C — supabase CLI with linked project

```bash
supabase login
supabase link --project-ref <your-project-ref>
supabase db push
```

---

## 6. Verification Steps

### 6a. Quick bucket check (dashboard)

1. Supabase dashboard → **Storage** → **Buckets**
2. Confirm `rep-videos` and `rep-thumbnails` are listed
3. Confirm neither bucket shows the "Public" badge
4. Click each bucket → **Settings** — verify file size limits and MIME types

### 6b. Automated script

```bash
# Set your Supabase URL and service role key
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=<service-role-key> \
node scripts/verify-storage.mjs
```

The script:
- Lists all buckets and checks existence, visibility, size limits
- Attempts a probe upload to `rep-videos/_verify-probe/...`
- Generates a signed URL for the probe object
- Deletes the probe object to clean up
- Checks for expected RLS policies via a DB RPC (if helper exists)
- Exits 0 on all-pass, exits 1 with detail on any failure

### 6c. Verification SQL queries

Run these in the Supabase SQL editor to confirm the live state:

#### Check buckets exist with correct config

```sql
select
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types,
  created_at
from storage.buckets
where id in ('rep-videos', 'rep-thumbnails')
order by id;
```

Expected result — two rows:
| id | name | public | file_size_limit | allowed_mime_types |
|----|------|--------|----------------|--------------------|
| rep-thumbnails | rep-thumbnails | false | 10485760 | {image/jpeg,image/png,image/webp} |
| rep-videos | rep-videos | false | 157286400 | {video/mp4,video/quicktime,video/webm} |

#### Check RLS policies on storage.objects

```sql
select
  policyname,
  cmd,
  qual
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
  and policyname like 'rep_%'
order by policyname;
```

Expected: 8 rows — one per policy name in the table above.

#### Check helper function exists

```sql
select
  routine_name,
  routine_type,
  data_type
from information_schema.routines
where routine_schema = 'public'
  and routine_name = 'storage_path_athlete_id';
```

Expected: 1 row with `routine_type = 'FUNCTION'`.

### 6d. Manual smoke test (end-to-end)

This is the only test that proves the full upload flow works with a real user JWT. It
cannot be automated without a real browser auth session.

```
Pre-conditions:
  - NEXT_PUBLIC_DEMO_MODE=false
  - NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY set
  - SUPABASE_SERVICE_ROLE_KEY set (for server actions)
  - Migration applied (buckets exist)
  - At least one athlete account in the Supabase Auth users table

Steps:
  1. Run: npm run dev
  2. Navigate to /login — log in as the test athlete
  3. Navigate to /app/capture
  4. Select a movement, set source to "upload"
  5. Choose a small .mp4 file (< 10 MB for speed)
  6. Submit the rep
  7. Observe the progress bar in the UI (0 → 100%)
  8. Confirm redirect to /app/processing/{repCaptureId}
  9. Confirm redirect after ~2s to /app/result/{repCaptureId}
  10. In Supabase dashboard → Storage → rep-videos:
      Navigate to {athleteId}/{sessionId}/{repCaptureId}/
      Confirm the file is present
  11. In Supabase SQL editor run:
      select video_path, storage_bucket, analysis_status
      from public.rep_captures
      where id = '<repCaptureId>';
      Confirm video_path is not null and analysis_status = 'completed'
```

---

## 7. What Must Be Done in the Live Project vs. Locally

| Task | Where |
|------|-------|
| Apply `20260406120000_vanta_initial_schema.sql` | **Live Supabase project** — SQL editor or CLI push |
| Apply `20260407130000_analytics_events.sql` | **Live Supabase project** |
| Apply `20260407150000_storage_delete_policies.sql` | **Live Supabase project** |
| Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Vercel env vars** (production + preview) |
| Set `SUPABASE_SERVICE_ROLE_KEY` | **Vercel env vars** (never client-side) |
| Run `node scripts/verify-storage.mjs` | **After migration** — from dev machine or CI |
| Manual smoke test (real file upload) | **Against live project** — cannot be done locally without real credentials |
| Enable Supabase Auth email provider | **Live Supabase project** — Authentication → Providers → Email |
| Configure Auth site URL and redirect URLs | **Live Supabase project** — Authentication → URL configuration |

Supabase local development (`supabase start`) is supported but not required for the
beta launch. The project does not use the local Supabase Docker stack.

---

## 8. Known Gaps and Non-Issues

| Item | Status |
|------|--------|
| No `supabase/config.toml` | Not needed for dashboard-based deployment. Add when adopting supabase CLI local dev. |
| No DELETE from code yet | Delete policies exist in migration but no client code calls them. Required for cleanup jobs — deferred to post-beta. |
| No file deduplication | `x-upsert: false` prevents silent overwrites but does not deduplicate. Two uploads of the same file create two paths. Expected for the retry flow. |
| Thumbnail upload | `rep-thumbnails` bucket is ready. `uploadRepThumbnailFromClient` is implemented. Upload is not yet wired in `handleSubmit` — deferred to B-02 follow-up. |
| Signed URL expiry | Default 15 minutes. If a result page is open for > 15 min the URL will expire. A URL refresh mechanism is needed before GA — deferred. |
| Storage egress costs | Not estimated. At beta scale (1–3 coaches, < 100 reps/week) costs are negligible. Revisit at scale. |
