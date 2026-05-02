# Auth and Beta QA Checklist

Use this checklist to verify login, role routing, and beta behavior without needing to read code.

## Environments

- Local: your machine (`npm run dev`)
- Staging: pre-production shared environment
- Production: live customer-facing environment

Run all checks in each environment before a release.

## Required Environment Variables

### Local

- `NEXT_PUBLIC_DEMO_MODE` (`true` for demo-only checks, `false` for production-auth checks)
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (required for invite/role onboarding flows)
- `NEXT_PUBLIC_SITE_URL` (must match local callback URL)

### Staging / Production

- `NEXT_PUBLIC_DEMO_MODE=false` for real auth and role gating
- Supabase URL/keys configured for that environment
- Auth redirect URL includes `/auth/callback`

If any auth action immediately fails with generic errors, verify env vars first.

## Test Accounts

- Athlete account (email/password)
- Coach account (email/password)
- Fresh invitee email (not yet registered)

## Checklist: Local (Production Mode)

Set `NEXT_PUBLIC_DEMO_MODE=false` before this section.

### 1) Signup

- Steps:
  - Go to `/signup`
  - Create a new athlete account
  - Complete email confirmation if required
- Expected result:
  - Account is created
  - Callback succeeds
  - User can reach authenticated flow
- Failure symptoms:
  - Redirect loop back to login
  - Callback error query string (`auth-callback-failed`)
- Likely fix area/file:
  - `src/app/(auth)/signup/page.tsx`
  - `src/app/auth/callback/route.ts`
  - `src/middleware.ts`

### 2) Login

- Steps:
  - Go to `/login`
  - Sign in with athlete and coach test accounts
- Expected result:
  - Athlete lands in `/app`
  - Coach lands in `/coach`
- Failure symptoms:
  - Wrong destination (athlete to coach pages or inverse)
  - Stuck on login despite valid credentials
- Likely fix area/file:
  - `src/middleware.ts`
  - `src/lib/auth/session-role.ts`
  - `src/app/(auth)/login/page.tsx`

### 3) Logout

- Steps:
  - From authenticated screen, log out
  - Navigate manually to `/app` and `/coach`
- Expected result:
  - User is signed out
  - Protected routes redirect to `/login`
- Failure symptoms:
  - Protected pages still accessible after logout
  - Session appears stale
- Likely fix area/file:
  - `src/components/nav/*`
  - `src/middleware.ts`
  - `src/lib/supabase/ssr.ts`

### 4) Reset Password

- Steps:
  - Open `/forgot-password`
  - Request reset email
  - Complete reset link flow
  - Login with new password
- Expected result:
  - Request always returns to `/login?message=check-email` (without leaking account existence)
  - Email link opens `/auth/callback?type=recovery&next=/login/reset-password`
  - Callback lands on `/login/reset-password` with valid session
  - New password works immediately at `/login`
- Failure symptoms:
  - Token/hash callback fails
  - Password reset page loops or 404s
- Likely fix area/file:
  - `src/app/(auth)/forgot-password/page.tsx`
  - `src/app/(auth)/login/reset-password/page.tsx`
  - `src/app/auth/callback/route.ts`

### 5) Invite Accept

- Steps:
  - Coach sends invite from coach flow
  - Open invite email link as invitee
  - Accept invite and complete auth
- Expected result:
  - Invite email link opens `/auth/callback?type=invite&next=/invite?...`
  - Callback lands on `/invite` with active session for invitee
  - Accept Invite sets password/profile and lands athlete in `/app`
  - Role/session aligns to invited athlete user
- Failure symptoms:
  - Invite page says invalid token
  - Role incorrect after accept
- Likely fix area/file:
  - `src/app/api/invite/route.ts`
  - `src/app/(auth)/invite/page.tsx`
  - `src/app/auth/callback/route.ts`

### 6) Athlete Landing

- Steps:
  - Login as athlete
  - Visit `/` directly
- Expected result:
  - Redirect to `/app`
- Failure symptoms:
  - User remains on marketing root
  - Redirect to wrong role area
- Likely fix area/file:
  - `src/middleware.ts`

### 7) Coach Landing

- Steps:
  - Login as coach
  - Visit `/` directly
- Expected result:
  - Redirect to `/coach`
- Failure symptoms:
  - User remains on root or lands in athlete routes
- Likely fix area/file:
  - `src/middleware.ts`
  - `src/lib/auth/session-role.ts`

### 8) Blocked Protected Routes

- Steps:
  - While logged out, visit `/app`, `/coach`, `/internal/dashboard`
  - While logged in as athlete, visit `/coach` and `/internal/dashboard`
  - While logged in as coach, visit `/app` and `/internal/dashboard`
- Expected result:
  - Logged out users go to `/login?next=...`
  - Wrong-role users are redirected to their own home
  - `/internal/*` stays admin-only
- Failure symptoms:
  - Direct access succeeds without correct role
  - Wrong-role loops
- Likely fix area/file:
  - `src/middleware.ts`

### 9) Demo Mode vs Production Mode

- Steps:
  - Set `NEXT_PUBLIC_DEMO_MODE=true`, restart app
  - Verify demo routes and screens are reachable without auth
  - Set `NEXT_PUBLIC_DEMO_MODE=false`, restart app
  - Verify production auth gating returns
- Expected result:
  - Demo mode bypasses auth and allows demo surfaces
  - Production mode enforces role-gated routes
- Failure symptoms:
  - Demo mode still requires auth
  - Production mode unintentionally bypasses auth
- Likely fix area/file:
  - `src/config/feature-flags.ts`
  - `src/middleware.ts`
  - `src/app/app/*/page.tsx` route toggles

## Staging and Production Execution Notes

- Repeat the same checklist with environment-specific accounts.
- Confirm that callback URLs and auth provider settings match exact domain.
- Do not use demo mode in production unless intentionally running a controlled demo build.

## Closed-Loop Beta Smoke (MVP 1)

Run this exact path once in **local**, **staging**, and **production**:

1. Login as athlete.
2. Upload one real clip from `/app/capture` (or run score-without-clip only for fallback testing).
3. Confirm processing redirects to `/app/result/[repId]`.
4. Confirm result shows exercise, movement score, source/confidence, top issue/cue, and saved status.
5. Confirm result appears in `/app/progress` history.
6. Login as coach and open `/coach/review/[repId]`.
7. Confirm coach sees context (exercise, load, movement score, source/confidence, velocity if present).
8. Approve or override, then confirm athlete result reflects review state.

Expected result:
- Full loop completes with no dead-end screen.
- Athlete and coach see the same rep context with role-appropriate actions.

Failure symptoms:
- Processing never resolves, result missing, review queue missing the rep, or role routing mismatch.

Likely fix area/file:
- Athlete flow: `src/components/athlete/demo-screens.tsx`, `src/components/athlete/result-screen.tsx`, `src/app/app/actions.ts`
- Coach flow: `src/components/coach/coach-screens.tsx`, `src/lib/supabase/repositories/coach-state-reader.ts`, `src/app/coach/actions.ts`

## Coach-Led Closed-Beta Smoke (MVP4 Loop)

Run in local/staging/production-like environments with real auth + upload enabled.

### 1) Coach signs in
- Expected result: coach lands in `/coach` with dashboard visible.
- Failure symptom: redirect to athlete app, login loop, or unauthorized screen.

### 2) Coach invites athlete
- Expected result: invite request succeeds with success state in athlete list.
- Failure symptom: invite fails, invalid-email state for valid email, or auth/provider error.

### 3) Athlete accepts invite
- Expected result: invitee completes auth callback and can access athlete app.
- Failure symptom: invalid invite token, callback failure, or wrong role after accept.

### 4) Athlete uploads analysis
- Expected result: upload reaches processing then writes a scored/pending-reviewed rep.
- Failure symptom: processing stuck, rep missing, or analysis status stays failed.

### 5) Athlete sees result + coaching plan
- Expected result: result page shows movement score, top issue/cue, and coaching plan section.
- Failure symptom: missing result content, confidence/review state mismatch, or empty output despite analysis row.

### 6) Coach sees athlete in roster
- Expected result: athlete appears in `/coach/athletes` with status + latest context.
- Failure symptom: athlete missing from roster or stale identity/status fields.

### 7) Coach sees pending review
- Expected result: uploaded rep appears in review queue when confidence/review status requires it.
- Failure symptom: rep never appears in queue or appears with wrong athlete mapping.

### 8) Coach opens athlete detail
- Expected result: detail page shows status, latest score/issue, trend, pending count, and recent analyses.
- Failure symptom: missing trend/history cards or no clear current athlete status.

### 9) Coach adds comment
- Expected result: comment saves and persists after refresh on coach surfaces.
- Failure symptom: comment disappears, save error, or appears on unrelated athlete/rep.

### 10) Coach publishes review
- Expected result: approve/override publishes with success state and locks duplicate publish action.
- Failure symptom: double-submit behavior, no publish confirmation, or review not persisted.

### 11) Athlete sees coach feedback
- Expected result: athlete result shows `Coach Feedback` only for published/reviewed rep comments.
- Failure symptom: private/unpublished comments leak, or published feedback missing.

### 12) Coach exports/prints report
- Expected result: review page report preview prints cleanly and can be saved as PDF.
- Failure symptom: print output missing key sections, includes private raw video URL, or print action fails.

### 13) Dashboard stats update
- Expected result: team dashboard reflects roster/review/analysis changes deterministically with fallback labels when sparse.
- Failure symptom: fabricated numbers, stale queue counts, or unclear `Not enough data yet` handling.

## Quick Triage Map

- Redirect/routing issues: `src/middleware.ts`
- Callback/token exchange issues: `src/app/auth/callback/route.ts`
- Invite flow issues: `src/app/api/invite/route.ts`, `src/app/(auth)/invite/page.tsx`
- Session role problems: `src/lib/auth/session-role.ts`
- Environment mismatches: `.env*`, deployment env settings

## Closed Beta Go/No-Go Checklist

Use this at release decision time. "Go" requires all items below to be true.

### Go Criteria (all required)

- [ ] `NEXT_PUBLIC_DEMO_MODE=false` on the deployed host (explicit string, not unset).
- [ ] Protected routes verified: `/app`, `/coach`, `/internal/*` block unauthenticated/wrong-role access.
- [ ] Role landing verified: athlete -> `/app`, coach -> `/coach`.
- [ ] Invite email verified end-to-end (send -> callback -> accept).
- [ ] Reset email verified end-to-end (request -> callback -> password update).
- [ ] Upload/storage verified with real file and clear failure handling.
- [ ] Analysis result persists and is visible on result page.
- [ ] History page loads real saved result (not seeded/demo output).
- [ ] Coach roster updates from live data.
- [ ] Coach review + publish flow works.
- [ ] Athlete sees published feedback (and only published feedback).
- [ ] Report print/export works from coach review flow.
- [ ] Readiness endpoint is green, or any warnings are explicitly accepted as staged/non-blocking.
- [ ] Stripe is hidden, disabled, or clearly staged when not fully live.

### No-Go Conditions (any one blocks launch)

- [ ] Protected routes open without auth.
- [ ] Upload fails due to storage bucket/RLS/config and no operator-readable diagnosis.
- [ ] Invite/reset email flows fail.
- [ ] Coach can access unrelated athlete.
- [ ] Athlete can access unrelated result.
- [ ] Checkout appears live but fails in practice.
- [ ] Readiness status falsely reports ready.
- [ ] Demo mode is enabled in staging/prod beta deployment.
- [ ] Analysis cannot persist a result.

### Code-Ready vs Infra-Ready Split

- **Code-ready:** local/unit/integration checks pass; route/auth/upload logic is correct in repository state.
- **Live-infra-ready:** deployed environment has valid env vars, Supabase policies/storage, email provider, and Stripe posture aligned with launch intent.
- A release is **Go** only when both are true.
