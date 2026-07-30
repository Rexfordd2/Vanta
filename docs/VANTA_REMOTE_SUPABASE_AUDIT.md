# Vanta Remote Supabase Audit

> **Audit date:** 2026-07-30  
> **Scope:** Phase A remote identification + ledger/schema compare; Phase B verification (no pending migrations applied)  
> **Operator rule:** Never print secret values. Forward-only corrections only. Stop on ambiguous identity or divergent ledgers.

---

## Verdict

### **GO** (Supabase architecture + storage verification)

| Gate | Result |
|------|--------|
| Remote project identity unambiguous | **PASS** — Vanta `puwjpnmlfwaxtrjtxxsj` |
| Demo mode disabled | **PASS** — shell + deployment `false` |
| Local ↔ remote migration ledger | **PASS** — 18/18 versions aligned |
| Pending migrations to apply | **None** — `supabase db push` not required |
| Required tables / buckets present | **PASS** |
| RLS matrix (dedicated smoke accounts) | **PASS** |
| `verify-storage.mjs` | **PASS** (RPC policy-name check warns; dump confirms policies) |
| `smoke-test-upload.mjs` | **PASS** |
| `preflight:closed-beta` @ `https://vanta-beta.vercel.app` | **GO** (4 Stripe-related warnings) |

**Not in this gate:** live browser athlete upload on the deployed URL (SHIP §4.2 / §10.1 still manual). Optional Stripe billing secrets remain unset (readiness `degraded`, non-blocking for §A).

---

## Phase A — Remote identification

### Project identity (positive match)

| Field | Value | Evidence |
|-------|--------|----------|
| Project name | **Vanta** | `supabase projects list` (linked ●); `supabase/.temp/linked-project.json` |
| Project reference | **`puwjpnmlfwaxtrjtxxsj`** | CLI link + env host parse |
| API hostname | **`puwjpnmlfwaxtrjtxxsj.supabase.co`** | `NEXT_PUBLIC_SUPABASE_URL` in `.env.local`, `.env.preview.secure`, `.env.production.secure` |
| Database hostname | **`db.puwjpnmlfwaxtrjtxxsj.supabase.co`** | Supabase convention for linked project (CLI `db dump --linked` connected successfully) |
| Region | East US (Ohio) | `supabase projects list` |
| Created (UTC) | 2026-04-12 17:45:05 | `supabase projects list` |
| Environment using it | Local ops (`.env.local`), preview secure, production secure, and deployed **`https://vanta-beta.vercel.app`** | Host alignment in `/api/launch/status` + preflight |
| Demo mode | `false` | Env files + deployment `demoModeSetting="false"` |

### Vanta vs other Athlete Houze products (same org)

| Reference | Name | Linked? | Used by this repo? |
|-----------|------|---------|---------------------|
| `puwjpnmlfwaxtrjtxxsj` | **Vanta** | **Yes** | **Yes** |
| `axzszhtdngmeknljbrki` | VeloxProject | No | No |
| `lmcngclletjzukksyszp` | Velox.1 | No | No |
| `duuvyyvfqbzozuhzlbek` | Athlete Ledger | No | No |
| `juyggnkcwfwdbhguzdgn` | Gamespeed.v1 | No | No |

**Identity conclusion:** Remote target is unambiguously the **Vanta** project. Org contains other products; none of those refs appear in Vanta env files or the beta deployment host. Prior docs (`docs/MVP5_IMPLEMENTATION.md`) already recorded the same link.

**Stop conditions not triggered:** project identity clear; ledgers not divergent; demo mode off.

---

## Migration ledger comparison

`supabase migration list --linked` (2026-07-30):

| Local | Remote | Version |
|-------|--------|---------|
| 20260406120000 | 20260406120000 | initial schema |
| 20260407130000 | 20260407130000 | analytics_events |
| 20260407150000 | 20260407150000 | storage delete policies |
| 20260414000000 | 20260414000000 | write policies + camera angles |
| 20260427223000 | 20260427223000 | coach_comments |
| 20260429181000 | 20260429181000 | challenge_attempts |
| 20260502130000 | 20260502130000 | music_bank_tracks |
| 20260503120000 | 20260503120000 | music_tracks |
| 20260504000000 | 20260504000000 | music_tracks storage bucket |
| 20260505120000 | 20260505120000 | music_tracks Spotify provider |
| 20260511120000 | 20260511120000 | rep_captures upload_error |
| 20260511180000 | 20260511180000 | pipeline status / pose RLS |
| 20260511190503 | 20260511190503 | video RLS / storage hardening |
| 20260512200000 | 20260512200000 | analysis status graded |
| 20260513120000 | 20260513120000 | spotify_track_bpm_cache |
| 20260513130000 | 20260513130000 | rep video RLS / storage hardening |
| 20260601173000 | 20260601173000 | training games beta schema |
| 20260623120000 | 20260623120000 | capture_manifest |

**Phase B apply decision:** No pending migrations. Did **not** run `db push`, reset, drop, or rewrite history.

---

## Schema inventory (remote dump)

Source: `supabase db dump --linked -s public` / `-s storage` (operator-local under `tmp/`, gitignored).

### Required domain tables

| Domain | Remote object(s) | Notes |
|--------|------------------|-------|
| Profiles | `profiles` | RLS on |
| Coach profiles | `coach_profiles` | RLS on |
| Athlete profiles | `athlete_profiles` | RLS on |
| Sessions | `sessions` | RLS on |
| Rep captures | `rep_captures` (+ `upload_error`, `capture_manifest`) | RLS on |
| Rep analyses | `rep_analyses` (+ metric/fault/cue children) | RLS on |
| Coach reviews / overrides | `coach_reviews`, `coach_comments` | RLS on |
| Missions | `missions` | RLS on |
| Trials | **No `trials` table** — product trials use `challenge_attempts` + app routes | RLS on `challenge_attempts` |
| Billing customers | `billing_customers` | RLS on; row count 0 |
| Analytics events | `analytics_events` | RLS on |
| Beta leads | `beta_leads` | RLS on; row count 0 |
| Music tracks (retained) | `music_tracks`, `music_bank_tracks`, `spotify_track_bpm_cache` | RLS on; BPM cache deny anon/authenticated |

Supporting roster/catalog tables also present: `teams`, `team_coaches`, `team_athletes`, `movement_profiles`, `scoring_models`, `fault_definitions`, `cue_definitions`, `pose_frames`, `session_scores`, `trend_scores`, `achievements`.

### Remote object counts (structure)

| Object class | Count / note |
|--------------|--------------|
| Public tables | 30 |
| Public RLS enabled | 30 / 30 |
| Public policies | 72 |
| Indexes (public dump) | 49 |
| Constraints (ADD CONSTRAINT) | 101 |
| Storage object policies | 12 (rep-videos ×4, rep-thumbnails ×4, music-tracks ×4) |

### Row-count checks (exact, no user payloads)

Service-role `count` with `head: true` only — no emails, paths, or row bodies exported.

| Table | Count |
|-------|------:|
| profiles | 44 |
| coach_profiles | 3 |
| athlete_profiles | 42 |
| teams | 2 |
| team_coaches | 2 |
| team_athletes | 4 |
| sessions | 45 |
| rep_captures | 69 |
| rep_analyses | 64 |
| pose_frames | 0 |
| coach_reviews | 5 |
| coach_comments | 4 |
| missions | 0 |
| challenge_attempts | 50 |
| billing_customers | 0 |
| analytics_events | 64 |
| beta_leads | 0 |
| music_tracks | 5 |
| music_bank_tracks | 3 |
| spotify_track_bpm_cache | 0 |
| metric_scores / detected_faults / recommended_cues | 0 |
| session_scores / trend_scores / achievements | 0 |
| movement_profiles | 5 |
| scoring_models / fault_definitions / cue_definitions | 0 |

Note: `supabase inspect db table-stats` estimated 0 rows (stale stats). Exact counts above are authoritative for this audit.

### Required buckets

| Bucket | public | file_size_limit | allowed_mime_types |
|--------|--------|-----------------|--------------------|
| `rep-videos` | false | 157286400 (150 MiB) | video/mp4, video/quicktime, video/webm |
| `rep-thumbnails` | false | 10485760 (10 MiB) | image/jpeg, image/png, image/webp |
| `music-tracks` | false | 20971520 (20 MiB) | audio/mpeg, audio/mp3 |

---

## Phase B — Apply / verify

### Migrations applied this run

**None.** Ledger already synchronized; applying anything would risk no-op noise or history rewriting.

### Verification commands run

| Command | Result |
|---------|--------|
| `node scripts/verify-storage.mjs` | PASS (exit 0); warn: `verify_storage_policies` RPC absent — policies confirmed via storage schema dump |
| `node scripts/smoke-test-upload.mjs` | PASS (33 checks) after FK-safe athlete fixture fix |
| `node scripts/staging-auth-rls-smoke.mjs` | PASS 25 / FAIL 0 |
| `node scripts/music-upload-smoke.mjs` | PASS |
| `node scripts/music-tracks-rls-smoke.mjs` | PASS |
| `node scripts/challenge-attempts-rls-smoke.mjs` | PASS |
| `npm run preflight:closed-beta` (`LAUNCH_BASE_URL=https://vanta-beta.vercel.app`) | **RESULT: GO** (24 PASS / 4 WARN / 0 FAIL) |

### Smoke script fix included

`scripts/smoke-test-upload.mjs` previously inserted a random `athlete_id` without `auth.users` → `profiles` → `athlete_profiles`, violating `sessions_athlete_id_fkey`. Audit updated it to create a temporary confirmed athlete and delete the auth user on cleanup. Also sanitizes CRLF on bucket env vars.

---

## Exact blockers / warnings

| Item | Severity | Status |
|------|----------|--------|
| Ambiguous remote project | Blocker | Cleared |
| Divergent migrations | Blocker | Cleared |
| RLS isolation failures | Blocker | Cleared |
| Upload smoke failure | Blocker | Cleared |
| Demo mode enabled | Blocker | Cleared |
| `verify_storage_policies` RPC missing | Warning | Policies present in dump; optional RPC not installed |
| Stripe secrets missing on deploy | Warning | Readiness `degraded`; optional for closed-beta §A |
| Transient `/api/launch/status` or readiness 500 during first probes | Transient | Cleared on re-run; document cold-start flakiness |
| Live browser athlete upload | Manual follow-up | Still required before cohort invites |

---

## Rollback / forward-fix procedure

### If a future migration mis-applies

1. **Do not** `db reset` remote. **Do not** delete or rewrite `supabase_migrations.schema_migrations` rows.
2. Prefer a **new forward migration** that restores prior policy/table definitions (`CREATE OR REPLACE` / `DROP POLICY IF EXISTS` + recreate / additive columns only).
3. If a bad migration is detected **before** data writes: mark the issue in ops notes, ship a corrective migration, `supabase db push` only after `migration list` shows a single pending local version.
4. Storage bucket MIME/size mistakes: fix via forward SQL `update storage.buckets …` migration, not dashboard-only drift when avoidable.
5. App rollback: point Vercel back to last known good deploy; Supabase schema stays forward-compatible when migrations are additive.

### If identity ever becomes ambiguous again

Stop. Re-run `supabase projects list`, compare env host refs, and require human confirmation before any `db push`.

---

## Related evidence docs

- [`docs/VANTA_RLS_MATRIX.md`](./VANTA_RLS_MATRIX.md)
- [`docs/VANTA_STORAGE_EVIDENCE.md`](./VANTA_STORAGE_EVIDENCE.md)
