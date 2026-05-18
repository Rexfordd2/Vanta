# Manual RLS verification checklist (workout videos, analysis, BPM cache)

Use two Supabase test users: **Athlete A**, **Athlete B** (not on the same assigned coach relationship unless testing coach reads). Use the **anon** or **authenticated** Supabase client with the user JWT — never put the service role in the browser.

## Database (`public` tables)

1. **rep_captures (Athlete A)**  
   - As A: `select` / `insert` / `update` rows where `athlete_id = A` should succeed.  
   - As B: `select` / `update` rows owned by A should return **no rows** (or RLS error depending on client).

2. **rep_analyses + metric_scores (Athlete A)**  
   - As A: can read (and write where migrations allow) rows tied to A’s `athlete_id`.  
   - As B: no access to A’s analysis rows.

3. **spotify_track_bpm_cache**  
   - As authenticated or anon: any `select` / `insert` / `update` / `delete` should affect **zero rows** or fail.  
   - As service role (server only): `select` / `upsert` used by the app should succeed.

## Storage (`rep-videos`, `rep-thumbnails`)

Buckets must stay **private** (`public = false` in Dashboard).

1. **Athlete A upload**  
   - Path must look like `{A}/{sessionId}/{repId}/{file}` (videos) or `{A}/{sessionId}/{repId}/thumbnail/{file}` (thumbnails).  
   - Upload with A’s JWT should succeed for **Insert** (and **Update** for upsert).

2. **Wrong prefix**  
   - As A, try uploading to `{B}/...` — should **fail** (RLS).

3. **Malformed path**  
   - As A, try uploading to `{A}/not-a-uuid/...` — should **fail** (`storage_rep_*_path_valid`).

4. **Athlete B**  
   - As B, try to read or delete an object under `{A}/...` — should **fail** unless B is an assigned coach for A (then read/delete may succeed by design).

5. **Public URL**  
   - Confirm there is **no** public object URL for workout video objects unless you intentionally enable a future share feature.

## Service role / worker

1. Run the internal rep video pipeline (or any job using `SUPABASE_SERVICE_ROLE_KEY`) against a rep owned by A — status transitions on `rep_captures` and writes to `rep_analyses` should still succeed **without** a user JWT.

---

**Pass criteria:** Users can only mutate storage objects under their own first path segment; cross-user table access is denied; BPM cache is inaccessible from user JWTs; workers using the service role still process reps.
