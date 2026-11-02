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
| `current_user_role()` | JWT `app_metadata.role` only (`athlete`, `coach`, `admin`). Not `profiles.role` or `user_metadata`. |
| `is_team_coach(team_id)` | Team coach membership |
| `is_team_athlete(team_id)` | Team athlete membership |
| `is_assigned_athlete(athlete_id)` | Coach↔athlete linkage via teams |
| `is_shared_team_coach(coach_id)` | Shared-team coach visibility |
| `storage_path_athlete_id(name)` | First path segment → athlete UUID |
| `storage_rep_videos_path_valid(name)` | `{athlete}/{session}/{rep}/{file}` |
| `storage_rep_thumbnails_path_valid(name)` | Thumbnail path shape |
| `is_arena_match_host(match_id)` | Match creator |
| `is_arena_match_participant(match_id)` | Joined/invited/forfeited player |
| `is_arena_match_assigned_coach(match_id)` | Coach of any player |
| `arena_display_label(athlete_id)` | Opt-in adult display name, else `Athlete` |
| `is_arena_room_host(room_id)` | Party room creator |
| `is_arena_room_member(room_id)` | Party roster member |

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
| `arena_matches` | participant/host | insert self + host status | assigned read | blocked | denied |
| `arena_match_players` | participant/host | self join_status only | assigned read | blocked | denied |
| `arena_match_results` | participant/host | **none** (RPC finalize) | assigned read | blocked | denied |
| `arena_invites` | creator/redeemer | host insert | n/a | blocked | denied |
| `arena_rooms` | host/member | **none** (RPC create/start/join) | n/a | blocked | denied |
| `arena_room_members` | host/member | **none** (RPC) | n/a | blocked | denied |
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

### Arena competition domain (`20260915041607_arena_competition_domain.sql`)

Contract tests in `src/tests/arena-domain-rls.test.ts`. Live multi-account smoke is not applied to remote until operator approval.

| Case | Enforcement |
|------|-------------|
| Participant/host read match | RLS select |
| Unrelated user 0 rows | RLS select |
| Invitee preview via hashed token RPC | `arena_preview_invite` (anon + authenticated) |
| Replay redeem rejected | `arena_redeem_invite` → `replay` |
| Same-user re-open | `already_redeemed` then play |
| Async duel completes | finalize RPC completes when both joined players have results |

### Arena async friend challenge (`20260915161152_arena_async_friend_challenge.sql`)

| Case | Enforcement |
|------|-------------|
| Anon preview | hash-gated projection only |
| Redeem | authenticated; one-time; `replay` for a second user |
| Rules snapshot | no video/legal-name keys |
| Private match read | existing participant RLS |
| Client cannot write results | no INSERT/UPDATE grant + trigger |
| Host cannot rewrite analysis | results RPC only; no analysis columns copied |
| Minor display default | `arena_display_label` requires 18+ and opt-in |

### Arena party rooms (`20260915163729_arena_party_rooms.sql`)

| Case | Enforcement |
|------|-------------|
| Host/member read room | RLS select |
| Unrelated user 0 rows | RLS select |
| Join | hashed code RPC; no friend graph |
| Capacity | Score Attack 2–12; Head to Head 2 |
| Started room | new joins return `started` |
| Scores | persist on `arena_match_results` via finalize; room turn sync after score |
| Display | `arena_room_display` labels + scores only |
| Client writes | no INSERT/UPDATE grant on rooms/members |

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
