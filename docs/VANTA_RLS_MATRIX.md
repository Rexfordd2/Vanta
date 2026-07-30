# Vanta RLS Matrix

> **Audit date:** 2026-07-30  
> **Remote:** Vanta `puwjpnmlfwaxtrjtxxsj`  
> **Accounts:** dedicated smoke users (`*-smoke@vanta.test`) — passwords generated/reset in-process only, never logged.

---

## Summary

| Check | Result |
|-------|--------|
| RLS enabled on all audited public tables | **PASS** (30/30) |
| Athlete owns own path / rows | **PASS** |
| Coach limited to linked athletes | **PASS** |
| Unrelated coach/athlete blocked | **PASS** |
| Anon cannot read private tracks / music objects | **PASS** |
| Service-role ops remain server-only (no client key) | **PASS** (by construction + readiness) |
| DELETE policies (storage + music rows) | **PASS** |

---

## Helper functions (authorization)

Remote public helpers used by policies:

| Function | Role |
|----------|------|
| `current_user_role()` | Role claim for policy branches |
| `is_team_coach(team_id)` | Team coach membership |
| `is_team_athlete(team_id)` | Team athlete membership |
| `is_assigned_athlete(athlete_id)` | Coach↔athlete linkage via teams |
| `is_shared_team_coach(coach_id)` | Shared-team coach visibility |
| `storage_path_athlete_id(name)` | First path segment → athlete UUID |
| `storage_rep_videos_path_valid(name)` | `{athlete}/{session}/{rep}/{file}` |
| `storage_rep_thumbnails_path_valid(name)` | Thumbnail path shape |

Policies use `auth.uid()` (not mutable `user_metadata`).

---

## Table matrix (expected policy behavior)

| Table | Athlete SELECT | Athlete INSERT/UPDATE | Coach (assigned) | Coach (unrelated) | Anon |
|-------|----------------|-------------------------|------------------|-------------------|------|
| `profiles` | self (+ limited peer as designed) | self | via select rules | limited | denied by RLS |
| `athlete_profiles` | self | self | assigned | blocked | denied |
| `coach_profiles` | limited | self (coach) | self | limited | denied |
| `sessions` | own | own | assigned athlete | blocked | denied |
| `rep_captures` | own | own | assigned | blocked | denied |
| `rep_analyses` | own | own / assigned insert rules | assigned | blocked | denied |
| `coach_reviews` | own athlete rows | n/a | insert/update own assigned | blocked | denied |
| `coach_comments` | own athlete rows | n/a | insert assigned | **RLS reject** | denied |
| `missions` | own / assigned | coach / self-assign policies | owner rules | blocked | denied |
| `challenge_attempts` (trials) | own | own only | assigned read | blocked | denied |
| `billing_customers` | self select | server/service | n/a | n/a | denied |
| `analytics_events` | per migration policies | server ingest path | n/a | n/a | restricted |
| `beta_leads` | public insert policy only as designed | marketing insert | n/a | n/a | insert-only path |
| `music_tracks` | own private + presets | own | n/a | peer private hidden | **0 rows** |
| `spotify_track_bpm_cache` | deny | deny | deny | deny | deny |

Grants show `GRANT ALL … TO anon/authenticated` (Supabase default); **RLS is the enforcement layer**.

---

## Direct smoke evidence

### `scripts/staging-auth-rls-smoke.mjs` — 25 PASS / 0 FAIL

| Case | Result |
|------|--------|
| Athlete reads own results | PASS |
| Athlete sees coach comments on own result | PASS |
| Athlete cannot see another athlete result | PASS (0 rows) |
| Coach reads assigned athlete results | PASS |
| Unrelated coach cannot comment | PASS (RLS violation) |
| Unrelated coach cannot read other coach’s athlete | PASS (0 rows) |
| Athlete JWT upload fixture to `rep-videos` | PASS |

### `scripts/challenge-attempts-rls-smoke.mjs`

| Case | Result |
|------|--------|
| Athlete insert/read own attempts | PASS |
| Athlete cannot read peer attempts | PASS |
| Athlete cannot insert for another athlete | PASS (RLS violation) |
| Assigned coach read | PASS |
| Unrelated coach read | PASS (0 rows) |

### `scripts/music-tracks-rls-smoke.mjs` + `music-upload-smoke.mjs`

| Case | Result |
|------|--------|
| Owner insert/read/delete private track | PASS |
| Peer cannot read/delete private track | PASS |
| Anon cannot read tracks | PASS |
| Owner signed URL; peer/anon cannot mint | PASS |
| Owner storage DELETE | PASS |

---

## Storage RLS (objects)

All policies **TO `authenticated` only** (no anon policies):

| Policy | Cmd | Predicate gist |
|--------|-----|----------------|
| `rep_videos_insert` / `update` | INSERT/UPDATE | path valid + first segment = `auth.uid()` |
| `rep_videos_read` / `delete` | SELECT/DELETE | owner **or** `is_assigned_athlete(...)` |
| `rep_thumbnails_*` | same pattern | thumbnail path validator |
| `music_tracks_storage_*` | CRUD | first segment = `auth.uid()` only |

Unauthenticated clients have no storage object policies → private video/music objects are not readable without a JWT + matching path (or service role on the server).

---

## Service-role / admin boundary

| Surface | Client (anon key + JWT) | Server (service role) |
|---------|-------------------------|------------------------|
| PostgREST tables | RLS enforced | Bypass RLS |
| Storage | RLS + bucket MIME/size | Bypass RLS; MIME/size still apply |
| `spotify_track_bpm_cache` | Explicit deny policies | Allowed for server cache writers |
| Launch readiness | N/A | Confirms service role present server-side |

**Requirement met:** admin/service-role operations remain server-only — service key is not a `NEXT_PUBLIC_*` env.

---

## Residual gaps

1. Optional `verify_storage_policies` RPC not installed — policy names verified via schema dump instead.
2. Automated role UUID env (`LAUNCH_VERIFY_ROLE_*`) unset — role checks skipped in preflight; dedicated smoke accounts cover the matrix above.
3. Browser-level coach dashboard review on live production data remains a manual SHIP item.
