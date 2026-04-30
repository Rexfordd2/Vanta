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

---

## 2026-04-29 Staging Smoke Update (Dedicated Smoke Accounts)

- Date/time (local): `2026-04-29 09:55 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: dedicated staging smoke accounts + upload fixture + coach/athlete/RLS smoke matrix

### Dedicated Staging Smoke Users

Provisioned/verified via `node scripts/staging-auth-rls-smoke.mjs` (passwords generated in-process, not printed or persisted):

- `coach-smoke@vanta.test` (`role=coach`)
- `athlete-smoke@vanta.test` (`role=athlete`)
- `athlete-unrelated-smoke@vanta.test` (`role=athlete`)
- `coach-unrelated-smoke@vanta.test` (`role=coach`)

Profile + roster wiring:

- `profiles`, `coach_profiles`, `athlete_profiles` upserted for all four users.
- Team A (`smoke-team-a`): `coach-smoke` + `athlete-smoke`.
- Team B (`smoke-team-b`): `coach-unrelated-smoke` + `athlete-unrelated-smoke`.

### Test Video Source

- No checked-in `.mp4`/`.mov` fixture was found in repo.
- Smoke used a synthetic tiny MP4 byte fixture uploaded to `rep-videos` as the athlete user to validate the authenticated upload path.

### Automated Smoke Probe

Command:

- `npm run smoke:staging` (with secure local env loaded from `.env.preview.secure`)

Result:

- `/api/health`: `PASS`
- `/api/launch/status`: `PASS` with staged/legacy warnings
- `/api/internal/readiness`: `PASS` transport, `overall=degraded`, Stripe-related fails/warns remain

### Coach/Athlete + RLS Smoke Matrix Execution

Command:

- `node scripts/staging-auth-rls-smoke.mjs`

Passes:

- Dedicated users can log in with staging credentials.
- Athlete upload fixture stored in `rep-videos`.
- Analysis rows persisted for both athletes.
- Coach can publish assigned athlete review (rep + analysis status updated to published).
- Athlete can read own results.
- Athlete cannot read unrelated athlete result.
- Assigned coach can read assigned athlete results.
- Unrelated coach cannot read another coach athlete result.

Failures / blockers:

- `coach_comments` table is missing in the target staging DB schema (`Could not find table public.coach_comments`).
- Because `coach_comments` is missing:
  - coach comment create path cannot be completed
  - athlete feedback comment visibility check fails
  - unrelated coach comment-write denial path cannot be validated on comment table

### Manual Coach/Athlete Loop Status

- Status: `UNVERIFIED (partial execution only)`
- Completed equivalent server/data checks for upload -> analysis persistence -> review publish -> RLS isolation.
- Full browser/manual sequence (invite email reception/accept flow, athlete UI feedback rendering, coach print/export UI) was not completed in this run.

### Updated Decision

- **Decision:** `NO-GO`
- **Why:** Required smoke gates did not fully pass (`coach_comments` schema gap blocks comment + athlete feedback checks; full manual loop incomplete).
- **MVP5:** deferred (unchanged).

---

## 2026-04-29 Staging Smoke Update (Post-migration + Manual Browser Attempts)

- Date/time (local): `2026-04-29 10:33-10:47 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: coach comments migration verification, final automated smoke with readiness bearer, manual invite acceptance, manual coach print/export

### Migration + Auth/RLS Regression Check

Applied to staging via `supabase db push --yes`:

- `20260414000000_write_policies_and_camera_angles.sql`
- `20260427223000_coach_comments.sql`

Validation:

- `public.coach_comments` is present and queryable.
- `node scripts/staging-auth-rls-smoke.mjs` => `25 PASS / 0 FAIL`.
- Comment path now passes:
  - assigned coach can comment on assigned athlete rep
  - athlete can read own published/attached coach comments
  - unrelated coach insert is denied by RLS

### Final Automated Smoke (with readiness bearer loaded)

Command:

- `npm run smoke:staging`

Result:

- `/api/health`: `PASS`
- `/api/launch/status`: `PASS`
- `/api/internal/readiness`: `PASS` (`200`)
- Roll-up: `PASS WITH STAGED ITEMS`
- Remaining staged items are Stripe readiness only:
  - fail: `stripe_secret_key`
  - fail: `stripe_price_id`
  - fail: `stripe_webhook_secret`
  - warn: `stripe_publishable_key`

### Manual Invite Flow (Browser)

Status: `PARTIAL PASS`

- Invite acceptance path was validated in browser by opening a valid one-time invite callback on staging and completing `/invite` form.
- Accept flow completed successfully and redirected to `/app`.
- This confirms callback + `acceptInviteAction` + athlete landing behavior on staging.
- Inbox-delivery proof (message receipt/open in mailbox UI) remains unverified in this run because a test mailbox client was not available in-session.

### Manual Coach Print/Export Flow (Browser)

Status: `BLOCKED`

- Repeated coach browser sign-in attempts for `coach-smoke@vanta.test` redirected back to `/` (unauthenticated shell) instead of establishing coach session in browser UI.
- Server-side credential check for the same account succeeded (`role=coach`), indicating a browser-session/auth-callback behavior mismatch during this run.
- Because coach UI session could not be held in-browser, print/export from coach review surface could not be executed in this pass.

### Updated Final Decision

- **Decision:** `NO-GO`
- **Why:** while DB migration, RLS/comment path, and automated smoke are now passing, required manual beta-proof gates are still incomplete:
  - invite **email receipt** evidence not captured in mailbox UI
  - coach print/export browser flow blocked by coach session/login behavior
- **MVP5:** deferred (unchanged).

---

## 2026-04-29 Staging Smoke Update (Fresh Invite Domain Verification)

- Date/time (local): `2026-04-29 20:30-20:43 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: external Supabase invite-link domain verification + invite accept rerun + roster-link confirmation

### Invite Send + Provider Log Evidence

- Fresh invite target mailbox: `inviteverify20260429a@mailinator.com`.
- Invite was issued with callback redirect rooted at:
  - `https://vanta-beta.vercel.app/auth/callback?next=/invite?coach=<coach-id>`
- Disposable provider/API evidence (`mailinator.com/api/v2`) confirms delivery and link metadata:
  - message subject: `You have been invited`
  - sender: `noreply@mail.app.supabase.io`
  - `links` payload includes Supabase verify URL with `redirect_to=https://vanta-beta.vercel.app/auth/callback?...`
  - no link entries to `https://vanta-athleteledger.vercel.app`
- Result: **invite email domain wiring is corrected to beta origin**.

### Invite Link Open + Acceptance Attempt

- Opened the fresh Supabase verify link from provider logs in browser.
- Flow redirected to:
  - `/invite?error=session-expired#access_token=...`
- `/invite` displayed:
  - `Your invite link has expired. Ask your coach to resend it.`
  - `No valid invite session found. Ask your coach to resend the invite link, or sign in if you already have an account.`
- Result: **invite accept path did not complete** in this run (athlete did not reach `/app`).

### Coach Roster Relationship Check

- Queried staging DB state for invited athlete user (`inviteverify20260429a@mailinator.com`) after link-open attempt.
- Observed:
  - auth user exists with `app_metadata.role=athlete`
  - `profiles`: missing
  - `athlete_profiles`: missing
  - `team_athletes`: no rows
- Result: **coach roster relationship did not update** (expected while accept flow remains incomplete).

### Automated Smoke / RLS Baseline Reference

- Prior verified baseline in this document remains:
  - `node scripts/staging-auth-rls-smoke.mjs`: `25 PASS / 0 FAIL`
  - `npm run smoke:staging`: transport `PASS`, readiness `degraded` with staged Stripe-only readiness items

### Updated Decision

- **Decision:** `NO-GO`
- **Why:**
  - invite email domain target is now correct (`vanta-beta.vercel.app`)
  - but required invite acceptance gate still fails (`session-expired` on invite completion path), so athlete landing + roster linkage proof is incomplete
  - closed-beta critical invite acceptance gate remains unresolved
- **Stripe:** deferred (unchanged)
- **MVP5:** optional/deferred (unchanged)

---

## 2026-04-29 Invite Callback Failure Diagnosis + Fix

Root cause (evidence-backed):

- Fresh invite links arrived at the app with fragment tokens, not query tokens:
  - `/invite?error=session-expired#access_token=...`
- `src/app/auth/callback/route.ts` only handled query params (`code` or `token_hash`).
- URL fragments (`#access_token`, `#refresh_token`) are browser-only and are not available in the server callback request, so the callback treated the request as missing tokens and redirected to `session-expired`.
- This explains the observed DB state after link open:
  - auth user exists with `app_metadata.role=athlete`
  - no `profiles`, `athlete_profiles`, or `team_athletes` rows (accept action never executed).

Fix implemented:

- `src/app/auth/callback/route.ts`
  - for invite/recovery flows with no query token, callback now redirects to safe `next` path instead of immediately forcing `session-expired`, allowing client hash-token hydration.
  - keeps open-redirect protection (`next` must be a safe relative path).
- `src/app/(auth)/invite/invite-session-hydrator.tsx` (new)
  - reads `#access_token/#refresh_token`, calls `supabase.auth.setSession(...)`, then reloads `/invite` without hash to establish cookie-backed session.
  - if hydration fails, sets `error=session-expired` with readable invite-expired copy.
- `src/app/api/invite/route.ts`
  - now writes `invited_by_coach_id` into `app_metadata` during invite issue (tamper-resistant claim source).
- `src/app/(auth)/actions.ts` (`acceptInviteAction`)
  - still upserts `profiles` + `athlete_profiles`.
  - now links invited athlete to the inviter coach's active team via `team_athletes` (from trusted `app_metadata.invited_by_coach_id`), then redirects to `/app`.

Regression coverage added:

- `src/tests/auth-callback-route.test.ts`
  - callback preserves invite `next` URL.
  - callback exchanges invite token + PKCE code paths.
  - missing query token for invite no longer misroutes valid fragment-token callbacks to `session-expired`.
  - open redirect defense for unsafe `next`.
- `src/tests/api-invite.test.ts`
  - asserts invite metadata writes `app_metadata.invited_by_coach_id`.
- `src/tests/invite-accept-action.test.ts` (new)
  - verifies invite accept creates profile rows and `team_athletes` relationship before redirecting to `/app`.
  - verifies missing session redirects to `/invite?error=session-expired`.
