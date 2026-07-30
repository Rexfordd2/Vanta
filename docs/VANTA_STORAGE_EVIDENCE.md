# Vanta Storage Evidence

> **Audit date:** 2026-07-30  
> **Remote:** Vanta `puwjpnmlfwaxtrjtxxsj` (`https://puwjpnmlfwaxtrjtxxsj.supabase.co`)  
> **Secrets:** never printed; keys only reported as set/unset.

---

## Verdict

**PASS** for bucket config, private access model, signed URL minting, DELETE policies, MIME/size limits, and upload smoke. Athlete JWT path covered by `staging-auth-rls-smoke` + music upload smokes; service-role probe covered by `verify-storage.mjs`.

---

## Buckets (live API)

| Bucket | public | file_size_limit | allowed_mime_types | Required? |
|--------|--------|-----------------|--------------------|-----------|
| `rep-videos` | **false** | **157286400** | video/mp4, video/quicktime, video/webm | Yes |
| `rep-thumbnails` | **false** | **10485760** | image/jpeg, image/png, image/webp | Yes |
| `music-tracks` | **false** | **20971520** | audio/mpeg, audio/mp3 | Retained private music |

No unexpected public buckets observed on this project.

---

## Storage policies (remote dump)

Confirmed on `storage.objects`:

- `rep_videos_read` / `rep_videos_insert` / `rep_videos_update` / `rep_videos_delete`
- `rep_thumbnails_read` / `rep_thumbnails_insert` / `rep_thumbnails_update` / `rep_thumbnails_delete`
- `music_tracks_storage_read` / `_insert` / `_update` / `_delete`

Insert/update require path validators + owning athlete UUID. Read/delete for rep media allow assigned coaches via `is_assigned_athlete`. Music storage is owner-only.

---

## `node scripts/verify-storage.mjs`

| Check | Result |
|-------|--------|
| Buckets exist | PASS |
| Private flags | PASS |
| File size limits | PASS |
| Policy names via RPC | **WARN** — `verify_storage_policies` RPC not installed; dump confirms policies |
| Service-role upload → signed URL → delete | PASS |
| Exit code | **0** |

---

## Signed URL expiration

| Probe | Result |
|-------|--------|
| Service-role `createSignedUrl(..., 60)` on `rep-videos` | PASS — URL host matches project; `token` query present |
| Upload smoke signed URL | PASS |
| Music owner signed URL (~playback) | PASS |
| Peer / anon mint for private music object | PASS — blocked (`Object not found`) |

Expiration is request-scoped (60s in probes). Clients must remint; no public durable URLs for private buckets.

---

## Unauthenticated private video access

| Probe | Result |
|-------|--------|
| Anon list on `rep-videos` root | Returns empty (no anon SELECT policy → no objects visible) |
| Anon signed URL for private music object | Blocked |
| Storage policies TO role | `authenticated` only |

Combined with private bucket flags, unauthenticated users cannot read private videos.

---

## DELETE policies

| Surface | Evidence |
|---------|----------|
| `rep_videos_delete` / `rep_thumbnails_delete` | Present in remote dump; owner or assigned coach |
| `music_tracks_storage_delete` | Present; owner path only |
| `verify-storage` probe delete | PASS |
| Upload smoke cleanup delete | PASS |
| Music upload smoke athlete delete object + row | PASS |

---

## File size and MIME limits

| Bucket | Limit verified | MIME verified |
|--------|----------------|---------------|
| `rep-videos` | 150 MiB | mp4 / quicktime / webm |
| `rep-thumbnails` | 10 MiB | jpeg / png / webp |
| `music-tracks` | 20 MiB | mpeg / mp3 |

Matches migration expectations (`verify-storage.mjs` + Storage API listBuckets).

---

## `node scripts/smoke-test-upload.mjs`

End-to-end service-role path (session → rep_capture → storage upload → status transitions → cleanup):

| Metric | Value |
|--------|-------|
| Result | **PASS** |
| Checks | 33 passed / 0 failed |
| Path shape | `{athleteId}/{sessionId}/{repId}/smoke-test-2026.mp4` |
| Fixture | Temporary auth user + profile + athlete_profile (FK-safe); deleted on cleanup |

Script fix in this audit: create real athlete fixture before session insert (avoids `sessions_athlete_id_fkey` failure); sanitize CRLF on bucket env vars.

---

## Closed-beta preflight storage section

`npm run preflight:closed-beta` with `LAUNCH_BASE_URL=https://vanta-beta.vercel.app`:

- Storage subsection: **PASS** (`verify-storage.mjs` exit 0)
- Deployment Supabase host matches shell: **PASS**
- Readiness `storage_buckets`: **ok**
- Overall preflight: **GO** (Stripe warnings only)

---

## Residual notes

1. Install optional `verify_storage_policies` RPC later if operators want name checks without dumps.
2. Complete one real browser athlete upload on `https://vanta-beta.vercel.app` before cohort invites (SHIP §4.2).
3. If `.env.local` bucket vars contain trailing `\r`, sanitize or remove — smoke script now tolerates CRLF.
