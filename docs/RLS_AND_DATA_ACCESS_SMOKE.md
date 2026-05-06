# RLS and Data Access Smoke

This checklist verifies that athlete/coach data access is scoped correctly in a live Supabase-backed environment.

Use it in staging or production-like environments with:
- `NEXT_PUBLIC_DEMO_MODE=false`
- real Supabase project
- real auth users (at least 2 athletes, 2 coaches)

## Scope and Tables

Primary tables involved:
- `profiles`
- `rep_captures`
- `rep_analyses`
- `coach_reviews`
- `coach_comments`
- team relationship tables (for example `teams`, `team_coaches`, `team_athletes`, invite-related tables)

## Test Data Setup

Create or identify:
- `coach_a`, `coach_b`
- `athlete_a`, `athlete_b`
- `athlete_a` assigned to `coach_a`
- `athlete_b` assigned to `coach_b`
- at least one analyzed rep for each athlete
- at least one coach comment/review for `athlete_a` rep from `coach_a`

Recommended prep:
1. Login as each athlete and upload at least one rep.
2. Login as each coach and open their athlete review screens.
3. Publish at least one review for `athlete_a`.

## Smoke Matrix

### 1) Athlete can only read own results
- **Manual app step:** login as `athlete_a`; open `/app/progress` and a result URL for `athlete_a`; attempt direct URL to `athlete_b` rep result.
- **Expected pass:** only `athlete_a` reps are visible; direct access to `athlete_b` rep is denied/empty.
- **Failure symptom:** `athlete_a` can view `athlete_b` reps or analysis details.
- **Likely fix area/file:** `src/app/app/actions.ts`, athlete repository readers under `src/lib/supabase/repositories/`, Supabase RLS policies for `rep_captures` and `rep_analyses`.

### 2) Athlete sees published coach comments on own results
- **Manual app step:** publish feedback for `athlete_a` rep as `coach_a`; login as `athlete_a`; open result page.
- **Expected pass:** published coach feedback appears on the matching rep.
- **Failure symptom:** published feedback missing for owner athlete.
- **Likely fix area/file:** `src/app/app/actions.ts` comment visibility mapping, `src/lib/coach/comment-visibility.ts`, `coach_comments` / `coach_reviews` RLS.

### 3) Athlete cannot see unpublished/private comments
- **Manual app step:** leave a comment/review draft (not published) for `athlete_a`; view result as `athlete_a`.
- **Expected pass:** unpublished/private comment is hidden from athlete view.
- **Failure symptom:** athlete sees coach-private draft/unpublished feedback.
- **Likely fix area/file:** comment publish gating in `src/app/app/actions.ts`, `src/lib/coach/comment-visibility.ts`, `coach_comments` / `coach_reviews` status policies.

### 4) Coach can read assigned athlete results
- **Manual app step:** login as `coach_a`; open `athlete_a` in coach roster and review.
- **Expected pass:** `coach_a` can list and open `athlete_a` reps and analyses.
- **Failure symptom:** assigned coach receives access errors for assigned athlete.
- **Likely fix area/file:** coach reader paths (`src/lib/supabase/repositories/coach-state-reader.ts`, coach actions), RLS join logic on team relationship tables.

### 5) Coach can write comments for assigned athletes
- **Manual app step:** login as `coach_a`; add comment on `athlete_a` rep.
- **Expected pass:** comment persists and reload shows it.
- **Failure symptom:** insert/update denied for assigned relationship.
- **Likely fix area/file:** coach review/comment mutations (`src/app/coach/actions.ts`), `coach_comments` INSERT/UPDATE policies.

### 6) Coach can publish reviews for assigned athletes
- **Manual app step:** login as `coach_a`; publish review on `athlete_a` rep.
- **Expected pass:** publish state persists; athlete later sees published feedback only.
- **Failure symptom:** publish fails or remains stuck in pending.
- **Likely fix area/file:** publish actions in `src/app/coach/actions.ts`, `coach_reviews` policy for assigned athletes.

### 7) Unrelated coach cannot access another coach athlete
- **Manual app step:** login as `coach_b`; try direct URL to `athlete_a` coach pages/reviews.
- **Expected pass:** access denied or no data for unrelated athlete.
- **Failure symptom:** `coach_b` can read/write `athlete_a` data.
- **Likely fix area/file:** team scoping in coach queries and RLS for `team_athletes`, `rep_captures`, `rep_analyses`, `coach_reviews`, `coach_comments`.

### 8) Unrelated athlete cannot access another athlete result
- **Manual app step:** login as `athlete_b`; open direct URL for `athlete_a` result.
- **Expected pass:** blocked/empty response.
- **Failure symptom:** cross-athlete data visible.
- **Likely fix area/file:** athlete ownership filters in app actions and RLS on `rep_captures` / `rep_analyses`.

### 9) Service-role-only actions stay server-side
- **Manual app step:** inspect browser network requests during invite/review/upload flows.
- **Expected pass:** no client request includes `SUPABASE_SERVICE_ROLE_KEY`; privileged writes happen via server routes/actions only.
- **Failure symptom:** service-role key exposed to browser bundle or used client-side.
- **Likely fix area/file:** `src/lib/supabase/env.ts`, server-only admin clients/routes (`src/lib/supabase/admin.ts`, `src/app/api/*`).

## SQL Spot Checks (Supabase SQL Editor)

Run these as an operator in Supabase SQL Editor. Unless explicitly marked otherwise, snippets below are **read-only** and safe for staging/production diagnostics.

### A) Policy existence check (read-only)

Confirms expected policy names exist for core beta access tables.

```sql
select schemaname,
       tablename,
       policyname,
       cmd,
       roles
from pg_policies
where schemaname = 'public'
  and tablename in (
    'team_coaches',
    'team_athletes',
    'rep_captures',
    'rep_analyses',
    'coach_reviews',
    'coach_comments'
  )
order by schemaname, tablename, policyname;
```

Expected highlights:
- `rep_captures_select`, `rep_captures_insert`, `rep_captures_update`
- `rep_analyses_select`, `rep_analyses_insert`, `rep_analyses_update`
- `coach_reviews_select`, `coach_reviews_insert`, `coach_reviews_update`
- `coach_comments_select`, `coach_comments_insert`, `coach_comments_update`
- `team_coaches_*` and `team_athletes_*` policies present

### B) Storage policy existence check (read-only)

Confirms upload/storage object policies exist on `storage.objects`.

```sql
select schemaname,
       tablename,
       policyname,
       cmd,
       roles
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
  and policyname in (
    'rep_videos_read',
    'rep_videos_insert',
    'rep_videos_update',
    'rep_videos_delete',
    'rep_thumbnails_read',
    'rep_thumbnails_insert',
    'rep_thumbnails_update',
    'rep_thumbnails_delete'
  )
order by policyname;
```

### C) Coach comments policy detail check (read-only)

Makes it easy to inspect whether policy expressions still match assignment-based access.

```sql
select policyname,
       cmd,
       roles,
       qual as using_expression,
       with_check
from pg_policies
where schemaname = 'public'
  and tablename = 'coach_comments'
order by policyname;
```

Expected shape:
- `coach_comments_select` allows coach owner, athlete owner, or assigned coach path
- `coach_comments_insert` requires `coach_id = auth.uid()` and assigned athlete
- `coach_comments_update` constrained to coach owner

### D) Team relationship integrity check (read-only)

Confirms active coach-athlete assignments backing RLS assumptions.

```sql
select tc.team_id,
       tc.coach_id,
       ta.athlete_id,
       tc.is_active as coach_active,
       ta.is_active as athlete_active
from team_coaches tc
join team_athletes ta on ta.team_id = tc.team_id
where tc.is_active = true
  and ta.is_active = true
order by tc.team_id, tc.coach_id, ta.athlete_id;
```

Optional focused check for smoke identities (replace UUIDs):

```sql
with ids as (
  select
    '00000000-0000-0000-0000-0000000000a1'::uuid as coach_a,
    '00000000-0000-0000-0000-0000000000a2'::uuid as coach_b,
    '00000000-0000-0000-0000-0000000000b1'::uuid as athlete_a,
    '00000000-0000-0000-0000-0000000000b2'::uuid as athlete_b
)
select tc.team_id, tc.coach_id, ta.athlete_id
from ids
join team_coaches tc on tc.coach_id in (ids.coach_a, ids.coach_b)
join team_athletes ta on ta.team_id = tc.team_id
where tc.is_active = true
  and ta.is_active = true
order by tc.coach_id, ta.athlete_id;
```

### E) rep_captures / rep_analyses visibility assumptions (read-only)

Checks that reps and analyses are athlete-linked and have expected review visibility state fields.

```sql
select rc.id as rep_capture_id,
       rc.athlete_id,
       rc.analysis_status,
       rc.created_at as capture_created_at,
       ra.id as rep_analysis_id,
       ra.status as analysis_status,
       ra.published_to_athlete,
       ra.review_status,
       ra.updated_at as analysis_updated_at
from rep_captures rc
left join rep_analyses ra on ra.rep_capture_id = rc.id
order by rc.created_at desc
limit 100;
```

Quick anomaly finder (reps with no active team mapping):

```sql
select rc.id as rep_capture_id,
       rc.athlete_id
from rep_captures rc
left join team_athletes ta
  on ta.athlete_id = rc.athlete_id
 and ta.is_active = true
where ta.athlete_id is null
order by rc.created_at desc
limit 100;
```

### F) Client exposure surface check for sensitive policies (read-only)

Goal: catch accidental `anon` policy exposure on sensitive beta tables.

```sql
select schemaname,
       tablename,
       policyname,
       cmd,
       roles
from pg_policies
where schemaname in ('public', 'storage')
  and tablename in (
    'rep_captures',
    'rep_analyses',
    'coach_reviews',
    'coach_comments',
    'team_coaches',
    'team_athletes',
    'objects'
  )
  and (
    'anon' = any(roles)
    or '{anon}'::name[] <@ roles
  )
order by schemaname, tablename, policyname;
```

Expected: **zero rows** for the tables above.

### G) Service-role-only operations stay server-side (operator check, non-SQL)

Use this together with Step 9 in the smoke matrix:
- Browser DevTools -> Network:
  - invite/review/upload requests should target server routes/actions (for example `/api/invite`, `/api/analyze`) and never include a service role key in client payloads/headers.
- Browser bundle inspection:
  - verify no literal `SUPABASE_SERVICE_ROLE_KEY` or service-role value appears in client assets.
- If any exposure is found, treat as immediate NO-GO.

If SQL-level policy checks are needed beyond these diagnostics, use impersonated JWT checks in a secure admin script, not browser clients.

## Live Dependency Note

These checks require a live Supabase project with auth, storage, and RLS policies enabled. They are not fully verifiable in demo mode or unit tests alone.
