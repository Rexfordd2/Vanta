# Live Staging Smoke Runbook

Purpose: prove or disprove closed-beta readiness in a production-like environment without guessing.

This runbook is operator-first: each step includes preconditions, action, expected result, failure symptom, likely fix area, and failure domain classification.

## Scope and Outcome

- Environment target: staging or production-like deployment with real Supabase/Auth/Storage.
- Not in scope: MVP5, gamification, paid coaching features, or architecture rewrites.
- Exit condition:
  - `GO` only if all critical checks pass and no closed-beta blocker remains.
  - `NO-GO` if any blocker remains in auth, upload, persistence, RLS isolation, or checkout posture clarity.

## Operator Inputs (Fill First)

- App base URL: `https://________________`
- Supabase project ref: `________________`
- Readiness bearer token (`INTERNAL_READINESS_SECRET`, if configured): `________________`
- Test users:
  - Coach A: `________________`
  - Coach B (unrelated team): `________________`
  - Athlete A (Coach A): `________________`
  - Athlete B (Coach B): `________________`
  - Fresh invitee mailbox: `________________`
- Test media:
  - Valid `.mp4` or `.mov` upload clip (< 150 MiB)
  - Optional invalid file for upload rejection test (`.txt` or oversized clip)

## Operator Command Pack (PowerShell)

Run from repo root:

```powershell
# 1) Set deployment target (required)
$env:LAUNCH_BASE_URL = "https://your-app.vercel.app"

# 2) Set shell/project alignment vars for storage checks (required for full preflight)
$env:NEXT_PUBLIC_SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
$env:SUPABASE_REP_VIDEOS_BUCKET = "rep-videos"         # optional if non-default
$env:SUPABASE_REP_THUMBNAILS_BUCKET = "rep-thumbnails" # optional if non-default

# 3) Optional: set readiness bearer if endpoint is token-gated
$env:INTERNAL_READINESS_SECRET = "<readiness-secret>"

# 4) Run closed-beta preflight gate (automated checks + blocker report)
npm run preflight:closed-beta

# 5) Optional full repo gate (if you need to re-verify code health in this branch)
npm run preflight:ship
```

Direct endpoint probes:

```powershell
# Health
curl "$env:LAUNCH_BASE_URL/api/health"

# Launch status (public-safe readiness posture)
curl "$env:LAUNCH_BASE_URL/api/launch/status"

# Internal readiness (add Bearer only if secret is configured)
curl -H "Authorization: Bearer $env:INTERNAL_READINESS_SECRET" "$env:LAUNCH_BASE_URL/api/internal/readiness"
```

## Evidence Rules

- For each numbered step below, record one of: `PASS`, `FAIL`, `BLOCKED`.
- Attach evidence at execution time: screenshot, response payload, table row, or network log.
- If a step fails, classify by failure domain immediately so ownership is clear.

---

## 1) Environment Verification

- Preconditions:
  - Correct staging URL is known.
  - Operator shell has `LAUNCH_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
- Action:
  - Run `npm run preflight:closed-beta`.
- Expected result:
  - Preflight does not report missing shell vars or URL format errors.
  - Any blockers are explicit and actionable.
- Failure symptom:
  - `LAUNCH_BASE_URL is not set` or shell Supabase vars missing.
- Likely fix area/file:
  - Shell/deployment config, `docs/deployment/ENVIRONMENT.md`, `.env.example`, `.env.local.example`, `scripts/launch-preflight.mjs`.
- Failure domain:
  - `env`

## 2) Readiness Endpoint Verification

- Preconditions:
  - Deployment reachable at `LAUNCH_BASE_URL`.
  - If token-gated, `INTERNAL_READINESS_SECRET` available.
- Action:
  - Probe:
    - `GET /api/health`
    - `GET /api/launch/status`
    - `GET /api/internal/readiness` (Bearer if required)
- Expected result:
  - `/api/health` returns `200` with status ok.
  - `/api/launch/status` exposes operator fields for:
    - `closedBeta.status`, `closedBeta.blockers`, `closedBeta.staged`
    - billing status
    - demo mode status
    - storage status
    - analysis source status
    - coach beta dependency status
  - `/api/internal/readiness` returns checks with actionable statuses.
- Failure symptom:
  - 401 on readiness with wrong/missing token, malformed payload, or `not_ready` with critical fails.
- Likely fix area/file:
  - `src/app/api/health/route.ts`
  - `src/app/api/launch/status/route.ts`
  - `src/app/api/internal/readiness/route.ts`
  - `src/lib/server/readiness.ts`
  - `src/lib/server/launch-status.ts`
- Failure domain:
  - `env` or `code` or `Supabase`

## 3) Demo Mode Verification

- Preconditions:
  - Launch status endpoint reachable.
- Action:
  - Inspect `/api/launch/status` deployment fields.
  - Verify:
    - `deployment.demoMode === false`
    - `deployment.demoModeSetting === "false"` (explicit closed-beta requirement)
- Expected result:
  - Demo bypass is off and explicitly configured off.
- Failure symptom:
  - `demoMode=true` or `demoModeSetting` missing/unset.
- Likely fix area/file:
  - Vercel env `NEXT_PUBLIC_DEMO_MODE=false`
  - `src/config/feature-flags.ts`
  - `src/middleware.ts`
  - `src/lib/server/readiness.ts`
- Failure domain:
  - `env` (primary), `code` (secondary)

## 4) Auth Signup/Login/Logout

- Preconditions:
  - `NEXT_PUBLIC_DEMO_MODE=false`.
  - Valid athlete and coach credentials available.
- Action:
  - Signup on `/signup`.
  - Login on `/login` as athlete and coach.
  - Logout from authenticated UI.
  - Verify protected route gating after logout (`/app`, `/coach`).
- Expected result:
  - Athlete lands in `/app`; coach lands in `/coach`.
  - Logout removes access to protected routes.
- Failure symptom:
  - Redirect loop, wrong role landing, stale protected access after logout.
- Likely fix area/file:
  - `src/middleware.ts`
  - `src/lib/auth/session-role.ts`
  - `src/app/(auth)/signup/page.tsx`
  - `src/app/(auth)/login/page.tsx`
  - `src/app/auth/callback/route.ts`
  - `src/lib/supabase/ssr.ts`
- Failure domain:
  - `code`, `Supabase`, or `env`

## 5) Invite Email Flow

- Preconditions:
  - Coach logged in.
  - Fresh invitee mailbox not already registered.
  - `NEXT_PUBLIC_APP_URL` set to deployed origin.
- Action:
  - Send invite from coach flow (`/api/invite`).
  - Open invite email.
  - Complete callback to `/invite`.
  - Accept invite and confirm athlete lands in `/app`.
- Expected result:
  - Invite email received.
  - Callback works.
  - Invite acceptance creates athlete session/profile correctly.
- Failure symptom:
  - No email, invalid token, callback failure, wrong role after accept.
- Likely fix area/file:
  - `src/app/api/invite/route.ts`
  - `src/app/(auth)/invite/page.tsx`
  - `src/app/auth/callback/route.ts`
  - `src/lib/server/readiness.ts` (`invite_route_dependencies`, `next_public_app_url`)
- Failure domain:
  - `email provider`, `env`, `Supabase`, or `code`

## 6) Reset Password Email Flow

- Preconditions:
  - Athlete account exists.
  - Email provider operational.
  - `NEXT_PUBLIC_APP_URL` configured to deployed origin.
- Action:
  - Request reset on `/forgot-password`.
  - Open reset email link.
  - Complete reset on `/login/reset-password`.
  - Re-login with new password.
- Expected result:
  - Reset email link resolves through `/auth/callback`.
  - Password update succeeds and new login works.
- Failure symptom:
  - No email, callback error, reset page loop/404, new password rejected.
- Likely fix area/file:
  - `src/app/(auth)/forgot-password/page.tsx`
  - `src/app/(auth)/login/reset-password/page.tsx`
  - `src/app/auth/callback/route.ts`
  - `src/lib/server/readiness.ts` (`auth_redirect_url`, `next_public_app_url`)
- Failure domain:
  - `email provider`, `env`, `Supabase`, or `code`

## 7) Athlete Upload Flow

- Preconditions:
  - Athlete logged in.
  - Required storage buckets present and private.
  - Valid video clip available.
- Action:
  - Go to `/app/capture`.
  - Start session and upload valid clip.
  - Confirm progress -> processing -> result flow.
  - Optional negative check: upload invalid file type/size for readable error.
- Expected result:
  - Valid upload reaches processing and then result.
  - Invalid upload is rejected with operator/athlete-readable reason.
- Failure symptom:
  - Upload never starts, 403/404 storage errors, stuck processing, unreadable error state.
- Likely fix area/file:
  - `scripts/verify-storage.mjs`
  - `src/lib/supabase/upload-client.ts`
  - `src/lib/uploads/upload-validation.ts`
  - `src/app/app/capture/page.tsx`
  - `src/app/api/analyze/route.ts`
  - `src/components/athlete/processing-screen.tsx`
- Failure domain:
  - `storage/RLS`, `Supabase`, `env`, or `code`

## 8) Analysis Persistence

- Preconditions:
  - At least one upload from Step 7 processed.
- Action:
  - Verify result exists on `/app/result/[repId]`.
  - Confirm persistence in DB (`rep_captures`, `rep_analyses`) via Supabase dashboard/SQL.
- Expected result:
  - Analysis row persists and can be reloaded.
- Failure symptom:
  - Result page missing data after refresh, row missing in DB, status not transitioning.
- Likely fix area/file:
  - `src/app/app/actions.ts`
  - `src/modules/analysis-adapters/analysis-orchestrator.ts`
  - `src/lib/supabase/repositories/analysis-mapper.ts`
  - `src/app/api/analyze/route.ts`
- Failure domain:
  - `Supabase`, `code`, or `env`

## 9) Athlete History/Result Visibility

- Preconditions:
  - Persistent rep(s) exist for athlete.
- Action:
  - Open `/app/progress`.
  - Open `/app/result/[repId]`.
  - Attempt direct URL for another athlete rep (should fail/empty).
- Expected result:
  - Athlete sees own history and results only.
  - No cross-athlete visibility.
- Failure symptom:
  - Missing own data, or cross-athlete data leak.
- Likely fix area/file:
  - `src/app/app/progress/page.tsx`
  - `src/app/app/result/[repId]/page.tsx`
  - `src/app/app/actions.ts`
  - `src/lib/supabase/repositories/athlete-state-reader.ts`
- Failure domain:
  - `storage/RLS`, `Supabase`, or `code`

## 10) Coach Roster Update

- Preconditions:
  - Coach and assigned athlete(s) exist.
  - Athlete has uploaded at least one rep.
- Action:
  - Login as coach.
  - Open `/coach` and `/coach/athletes`.
  - Verify roster cards/rows reflect latest athlete status and recent analysis context.
- Expected result:
  - Assigned athletes appear with current status; unrelated athletes do not.
- Failure symptom:
  - Missing assigned athlete, stale status, or unrelated athlete visible.
- Likely fix area/file:
  - `src/app/coach/page.tsx`
  - `src/app/coach/athletes/page.tsx`
  - `src/lib/supabase/repositories/coach-state-reader.ts`
  - `src/lib/coach/roster-status.ts`
- Failure domain:
  - `Supabase`, `storage/RLS`, or `code`

## 11) Coach Review/Publish

- Preconditions:
  - Pending/needs-review rep exists.
  - Coach assigned to athlete.
- Action:
  - Open `/coach/review` and `/coach/review/[repId]`.
  - Approve/override and publish.
  - Refresh to ensure persisted review state.
- Expected result:
  - Publish state persists once and is stable (no double-submit ambiguity).
- Failure symptom:
  - Rep missing from queue, publish fails/silently no-op, duplicate publish behavior.
- Likely fix area/file:
  - `src/app/coach/review/page.tsx`
  - `src/app/coach/review/[repId]/page.tsx`
  - `src/app/coach/actions.ts`
  - `src/lib/supabase/repositories/reviews.ts`
- Failure domain:
  - `Supabase`, `storage/RLS`, or `code`

## 12) Coach Comment Visibility

- Preconditions:
  - Coach can open athlete rep review.
- Action:
  - Save coach comment.
  - Confirm comment visible on coach surfaces immediately.
  - Publish review, then verify athlete sees published comment only.
  - Verify unpublished/private draft is not shown to athlete.
- Expected result:
  - Comment persistence and publish visibility rules are correct.
- Failure symptom:
  - Comment disappears, leaks before publish, or remains hidden after publish.
- Likely fix area/file:
  - `src/app/coach/actions.ts`
  - `src/app/app/actions.ts`
  - `src/lib/coach/comment-visibility.ts`
  - `src/lib/supabase/repositories/coach-comments.ts`
- Failure domain:
  - `storage/RLS`, `Supabase`, or `code`

## 13) Report Print/Export

- Preconditions:
  - Coach review page has a completed review/report.
- Action:
  - From `/coach/review/[repId]`, trigger print/export flow.
  - Save PDF and inspect output for core sections and absence of private-only/internal data.
- Expected result:
  - Printable report includes key summary, cue, and feedback sections, with clean layout.
- Failure symptom:
  - Missing sections, broken styling, print action fails, or private fields leak.
- Likely fix area/file:
  - `src/components/coach/report-preview.tsx`
  - `src/app/coach/review/[repId]/page.tsx`
  - `src/lib/coach/report-data.ts`
- Failure domain:
  - `code`

## 14) RLS/Data-Access Matrix

- Preconditions:
  - Four-user matrix available: Coach A/B and Athlete A/B on separate assignments.
- Action:
  - Execute `docs/RLS_AND_DATA_ACCESS_SMOKE.md` in full.
  - Validate:
    - Athlete sees own only.
    - Assigned coach sees assigned athlete data.
    - Unrelated coach/athlete cannot access each other’s reps/reviews/comments.
- Expected result:
  - Ownership and team scoping isolation holds in read and write paths.
- Failure symptom:
  - Cross-team read/write access, unpublished comment leakage, or assigned-user denial.
- Likely fix area/file:
  - `src/app/app/actions.ts`
  - `src/app/coach/actions.ts`
  - `src/lib/supabase/repositories/coach-state-reader.ts`
  - `src/lib/supabase/repositories/athlete-state-reader.ts`
  - Supabase policies on `rep_captures`, `rep_analyses`, `coach_reviews`, `coach_comments`, team mapping tables
- Failure domain:
  - `storage/RLS` and `Supabase` (primary), `code` (secondary)

## 15) Billing/Checkout Posture

- Preconditions:
  - Staging billing intent is known (`ready`, `staged`, or intentionally disabled).
- Action:
  - Inspect `/api/launch/status` billing object.
  - Open `/beta` and verify CTA semantics match posture:
    - `ready`: live checkout CTA expected.
    - `staged`/`disabled`: no misleading live-checkout promise.
  - If ready, run one Stripe test checkout end-to-end.
- Expected result:
  - User-facing billing messaging matches actual backend readiness.
  - No false “live” affordance when Stripe wiring is incomplete.
- Failure symptom:
  - Checkout CTA appears live but fails, or staged environment presents production-like buy path.
- Likely fix area/file:
  - `src/modules/billing/plans.ts`
  - `src/app/api/billing/checkout/route.ts`
  - `src/app/api/webhooks/stripe/route.ts`
  - `src/components/marketing/checkout-button.tsx`
  - `src/app/(marketing)/beta/page.tsx`
  - `src/app/(marketing)/checkout/success/page.tsx`
- Failure domain:
  - `Stripe-related`, `env`, or `code`

## 16) Final Go/No-Go Decision

- Preconditions:
  - Steps 1-15 executed with evidence.
- Action:
  - Mark each step as `PASS`, `FAIL`, or `BLOCKED`.
  - Apply gate:
    - `GO` only if all critical flows pass and no data-isolation/security blockers exist.
    - `NO-GO` for any unresolved blocker in auth, upload/storage, persistence, RLS isolation, invite/reset delivery, or misleading billing posture.
- Expected result:
  - Clear launch decision with owner-tagged remediation list.
- Failure symptom:
  - Ambiguous status, unclassified failures, or no owner/fix path.
- Likely fix area/file:
  - `scripts/launch-preflight.mjs`
  - `docs/AUTH_AND_BETA_QA_CHECKLIST.md`
  - `docs/RLS_AND_DATA_ACCESS_SMOKE.md`
  - `docs/closed-beta-launch-runbook.md`
- Failure domain:
  - `process` (operator execution quality), plus mapped technical domains from failed steps

---

## Smoke Execution Record Template

Use this block while executing:

- Step 1 Environment Verification: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 2 Readiness Endpoint Verification: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 3 Demo Mode Verification: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 4 Auth Signup/Login/Logout: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 5 Invite Email Flow: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 6 Reset Password Email Flow: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 7 Athlete Upload Flow: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 8 Analysis Persistence: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 9 Athlete History/Result Visibility: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 10 Coach Roster Update: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 11 Coach Review/Publish: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 12 Coach Comment Visibility: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 13 Report Print/Export: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 14 RLS/Data-Access Matrix: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 15 Billing/Checkout Posture: `PASS | FAIL | BLOCKED`
  - Evidence:
  - Failure domain:
  - Owner:
  - Ticket/issue:
- Step 16 Final Go/No-Go Decision: `GO | NO-GO`
  - Decision owner:
  - Date/time:
  - Blockers (if NO-GO):

## Current Agent Reachability Note

- Automated preflight run in this session returned `NO-GO` because required operator shell vars were not set:
  - `LAUNCH_BASE_URL`
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `SUPABASE_SERVICE_ROLE_KEY`
- Once those are set, rerun `npm run preflight:closed-beta` and execute Steps 2-16.
