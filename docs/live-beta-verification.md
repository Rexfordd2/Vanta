# Vanta — Live Beta Verification Log

> Purpose: Confirm the three critical founding cohort flows work end-to-end in a
> live production (or staging) environment before any coach is onboarded.
>
> Updated: April 8, 2026  
> Environment: ___________________________  
> Tester: ___________________________  
> App URL: ___________________________

**Launch-day procedure:** [`closed-beta-launch-runbook.md`](closed-beta-launch-runbook.md) (this file is evidence detail, not the step order).

Do not fill in the Evidence or Result columns speculatively. Only record what
actually happened. If a step cannot be executed yet (e.g. env vars not set),
mark it `BLOCKED` and note the blocker.

**Readiness checks (`GET /api/internal/readiness`):** When `INTERNAL_READINESS_SECRET`
is set, callers must send `Authorization: Bearer <same value>`. When it is
unset, the JSON route accepts any request (dev / trusted networks only). The
HTML panel at `/internal/readiness` is always gated by the same admin middleware
as other `/internal/*` routes (no query token).

---

## Global Prerequisites

All three flows below require these to be true first. Confirm each before
starting any flow.

| # | Prerequisite | How to confirm | Status |
|---|-------------|----------------|--------|
| P-01 | Supabase project live with all migrations applied | Run `node scripts/verify-storage.mjs`; expect exit 0 | |
| P-02 | `NEXT_PUBLIC_DEMO_MODE=false` **explicitly** in production (rebuild after setting) | `GET /api/launch/status` → `deployment.demoMode === false` and `deployment.demoModeSetting === "false"` | |
| P-03 | App deployed and reachable | `curl <APP_URL>/api/health` → `200` | |
| P-04 | At least one coach account exists | Supabase dashboard → Auth → Users → confirm `app_metadata.role = "coach"` | |
| P-05 | At least one athlete email available to invite (not yet registered) | Use a real mailbox you control | |

---

## Flow 1 — Athlete Rep Upload

**What this proves:** An authenticated athlete can select a movement, start a
session, upload a video file, and receive a scored result. This is the product's
core value loop.

### Prerequisites

| # | Prerequisite | How to confirm |
|---|-------------|----------------|
| F1-P1 | Storage buckets `rep-videos` and `rep-thumbnails` exist and have RLS policies | `node scripts/verify-storage.mjs` → all checks pass |
| F1-P2 | `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` set in Vercel | `GET /api/internal/readiness` (with Bearer if `INTERNAL_READINESS_SECRET` is set) → `supabase_service_role: ok`; or `/internal/readiness` in browser as admin |
| F1-P3 | An athlete account exists and can log in | Login at `/login` with athlete credentials → lands at `/app` |
| F1-P4 | A real `.mp4` or `.mov` video file is available (any file < 150 MiB) | Local file ready |

### Test Steps

| Step | Action | Expected result | Actual result | Pass/Fail |
|------|--------|-----------------|---------------|-----------|
| 1 | Log in as the test athlete at `/login` | Redirected to `/app` — no error, no loop | | |
| 2 | Navigate to `/app/capture` (or click "Start Rep" from the dashboard) | Capture screen loads; movement selector is visible | | |
| 3 | Select a movement (e.g. **First Step Acceleration**) | Movement confirmed in UI, "Start Session" button active | | |
| 4 | Click **Start Session** | `startSessionAction` fires; a session row is created in Supabase `sessions` table; capture controls become active | | |
| 5 | Select the test video file from disk | File is accepted; upload-progress bar appears | | |
| 6 | Submit the rep | Phase 1: `createRepCaptureAction` → `rep_captures` row with `analysis_status: "queued"` inserted; Phase 2: XHR upload fires to Storage; Phase 3: `analyzeRepAction` runs | | |
| 7 | Wait for upload to complete (progress hits 100%) | Progress bar completes; redirected to `/app/processing/<repId>` | | |
| 8 | Wait for analysis to complete on the processing page | Processing page redirects to `/app/result/<repId>` (or shows spinner while polling) | | |
| 9 | View result page | Score displayed; fault identified; coaching cue shown; no error state | | |
| 10 | Check Supabase `rep_captures` table | Row has `video_path` set, `storage_bucket = "rep-videos"`, `analysis_status = "completed"` | | |

### Evidence to Collect

- [ ] Screenshot of the result page with score visible
- [ ] Supabase table row: `rep_captures.video_path`, `analysis_status`, `storage_bucket`
- [ ] `rep_analyses` row exists and has `score` and `fault_id` populated
- [ ] Storage object present in Supabase dashboard under `rep-videos` bucket

### Failure States

| Failure | Likely cause | Resolution |
|---------|-------------|-----------|
| Login redirects to `/login` again | Session not established; Supabase env vars wrong or email confirmation required | Check `NEXT_PUBLIC_SUPABASE_ANON_KEY` and Supabase email settings |
| Upload progress bar never appears | `createRepCaptureAction` failed or file not selected | Check browser console; confirm `rep_captures` row was NOT inserted |
| Upload stalls at any % < 100 | Network issue or CORS misconfiguration on Storage | Check browser DevTools → Network → XHR to `supabase.co/storage/v1/object/...`; check response body |
| Upload returns 403 | RLS policy not satisfied — path prefix doesn't match `auth.uid()` | Verify athlete's `user.id` matches path prefix in storage; confirm migrations applied |
| Upload returns 404 | Bucket does not exist | Run `node scripts/verify-storage.mjs` and apply migrations |
| Processing page hangs | `analysis_status` never leaves `"processing"` | Check `orchestrateAnalysis` logs in Vercel function logs |
| Result page 404 | `rep_analyses` row not written | Check `writeRepAnalysis` Supabase error in function logs |

### Result

| | |
|-|-|
| **Outcome** | ☐ PASS &nbsp;&nbsp; ☐ FAIL &nbsp;&nbsp; ☐ BLOCKED |
| **Date/Time** | |
| **Tester** | |
| **Notes** | |

---

## Flow 2 — Coach Checkout (Stripe)

**What this proves:** An authenticated coach can subscribe to the Founding Coach
Beta plan. The Stripe session carries `client_reference_id = coach.user.id` so
the completed webhook auto-links the subscription to the correct `billing_customers`
row without manual intervention.

### Prerequisites

| # | Prerequisite | How to confirm |
|---|-------------|----------------|
| F2-P1 | `STRIPE_SECRET_KEY`, `STRIPE_PRICE_FOUNDING_COACH_MONTHLY`, `STRIPE_WEBHOOK_SECRET` set in production | `GET /api/internal/readiness` (with Bearer if secret set) → `stripe_secret_key: ok`, `stripe_price_id: ok`, `stripe_webhook_secret: ok` |
| F2-P2 | Stripe webhook endpoint registered for `POST <APP_URL>/api/webhooks/stripe` | Stripe dashboard → Webhooks → endpoint listed with events: `checkout.session.completed`, `customer.subscription.deleted`, `customer.subscription.updated` |
| F2-P3 | Coach account is logged in at `/coach` | `/coach` loads without redirect to `/login` |
| F2-P4 | Stripe test mode active (not live mode) for this verification | Stripe dashboard → top-left → "Test mode" toggle ON |
| F2-P5 | Test card ready: `4242 4242 4242 4242`, any future expiry (e.g. `12/30`), any CVC (`123`) | — |

### Test Steps

| Step | Action | Expected result | Actual result | Pass/Fail |
|------|--------|-----------------|---------------|-----------|
| 1 | Log in as the test coach at `/login` | Redirected to `/coach` | | |
| 2 | Navigate to `/beta` | Checkout section visible; **Start Checkout** button shown (not a plain text form) | | |
| 3 | Note the coach's `user.id` from Supabase Auth → Users | Record UUID: `___________________________` | | |
| 4 | Click **Start Checkout** | Button shows "Redirecting…"; `checkout_started` analytics event fires | | |
| 5 | Confirm `POST /api/billing/checkout` returns `{ url }` | Browser is redirected to `https://checkout.stripe.com/...` | | |
| 6 | Complete payment with test card `4242 4242 4242 4242` | Stripe checkout accepts the card; redirects to `<APP_URL>/checkout/success` | | |
| 7 | `/checkout/success` page loads | "You're in the founding cohort." heading visible; receipt email dispatched by Stripe | | |
| 8 | Check Stripe dashboard → test Events | `checkout.session.completed` event shows `client_reference_id` = coach UUID from step 3 | | |
| 9 | Check Supabase `billing_customers` table | Row exists with `profile_id` = coach UUID, `subscription_status = "active"`, `external_customer_id = cus_...` | | |
| 10 | Check Stripe dashboard → Webhook deliveries | Delivery for `checkout.session.completed` shows status `200` | | |

### Evidence to Collect

- [ ] Screenshot of Stripe checkout `client_reference_id` field (from Stripe dashboard → Payment → Metadata)
- [ ] `billing_customers` Supabase row: `profile_id`, `subscription_status`, `external_customer_id`, `billing_email`
- [ ] Stripe webhook delivery log showing `200` response
- [ ] `/checkout/success` page screenshot

### Failure States

| Failure | Likely cause | Resolution |
|---------|-------------|-----------|
| `/beta` shows a text form instead of checkout button | Checkout env not set or `getBillingReadiness()` returning `"staged"` | Set `STRIPE_SECRET_KEY` + `STRIPE_PRICE_FOUNDING_COACH_MONTHLY`; redeploy. Use `GET /api/launch/status` to confirm `billing.checkoutSessionConfigured` |
| "Redirecting…" stalls or shows error message | `POST /api/billing/checkout` returned non-200; check browser console | Check Vercel function log for `[billing/checkout] Stripe error:` |
| Stripe shows `client_reference_id: null` or absent | Coach was not logged in when the button was clicked | Coach must be authenticated before initiating checkout — confirm session cookie is present |
| Webhook delivery returns non-200 | `STRIPE_WEBHOOK_SECRET` mismatch or route error | Check Stripe webhook delivery → response body; check Vercel logs for `[webhooks/stripe]` |
| `billing_customers` row missing after successful Stripe payment | Webhook fired but Supabase upsert failed, or webhook not registered | Check Vercel logs for `[webhooks/stripe] Supabase upsert error:` |
| `billing_customers` row has `profile_id = null` | `client_reference_id` was not set at checkout time | Coach was unauthenticated; manually insert row with correct `profile_id` |

### Result

| | |
|-|-|
| **Outcome** | ☐ PASS &nbsp;&nbsp; ☐ FAIL &nbsp;&nbsp; ☐ BLOCKED |
| **Date/Time** | |
| **Tester** | |
| **Notes** | |

---

## Flow 3 — Coach Invite → Athlete Signup → Dashboard Access

**What this proves:** A coach can invite a new athlete by email. The athlete
receives the invite, sets a password, and is granted access to `/app` with the
`athlete` role — all without any manual Supabase configuration.

### Prerequisites

| # | Prerequisite | How to confirm |
|---|-------------|----------------|
| F3-P1 | Supabase email provider configured (SMTP or Supabase built-in) | Send a test auth email from Supabase dashboard → Auth → Email Templates → Preview |
| F3-P2 | Coach is logged in at `/coach` | `/coach` loads without redirect |
| F3-P3 | Athlete test email is a real mailbox you control and not already in Supabase Auth | Supabase dashboard → Auth → Users → email not listed |
| F3-P4 | `NEXT_PUBLIC_APP_URL` matches the deployed domain exactly | `GET /api/health`; or check Vercel env |

### Test Steps

| Step | Action | Expected result | Actual result | Pass/Fail |
|------|--------|-----------------|---------------|-----------|
| 1 | Log in as the test coach at `/login` | Redirected to `/coach` | | |
| 2 | From the coach dashboard, invite the test athlete email via `POST /api/invite` (or the invite UI if wired) | Returns `{ invited: true }`; no error | | |
| 3 | Check the athlete's inbox within 2 minutes | Invite email received from Supabase sender address | | |
| 4 | Click the invite link in the email | Browser navigates to `<APP_URL>/auth/callback?token_hash=...&type=invite&next=/invite?coach=<coachId>` | | |
| 5 | `auth/callback` exchanges the OTP token | No error; browser redirects to `/invite?coach=<coachId>` | | |
| 6 | `/invite` page loads with the "You're Invited" form | Name and password fields visible; no "no valid invite session" message | | |
| 7 | Fill in full name and a password (≥ 8 characters); click **Accept Invite** | `acceptInviteAction` fires; `profiles` row upserted with `role = "athlete"`; `athlete_profiles` row upserted; redirect to `/app` | | |
| 8 | `/app` (athlete dashboard) loads | Athlete sees their dashboard; no redirect to `/login`; no 403 | | |
| 9 | Check Supabase Auth → Users | Athlete user exists; `app_metadata.role = "athlete"` | | |
| 10 | Check Supabase `profiles` table | Row exists with correct `id`, `role = "athlete"`, `email`, `full_name` | | |
| 11 | Check Supabase `athlete_profiles` table | Row exists with `id` matching the athlete's auth UUID | | |
| 12 | Log out as athlete; log back in at `/login` | Session re-established; lands at `/app` again | | |

### Evidence to Collect

- [ ] Screenshot of received invite email (sender, subject, link domain)
- [ ] Screenshot of `/invite` page with form visible (proves session exchanged correctly)
- [ ] Screenshot of `/app` dashboard loaded as the athlete
- [ ] Supabase `profiles` row: `id`, `role`, `full_name`, `email`
- [ ] Supabase `athlete_profiles` row: `id`, `display_name`
- [ ] Supabase Auth user: `app_metadata.role = "athlete"`

### Failure States

| Failure | Likely cause | Resolution |
|---------|-------------|-----------|
| No invite email received after 5 minutes | Supabase email provider not configured; check Auth → Logs → Email | Configure SMTP in Supabase dashboard or use Resend/Postmark integration |
| Invite link redirects to `/login?error=auth-callback-failed` | OTP token expired (Supabase default: 24 hours) or used twice; `verifyOtp` failed | Resend the invite; check Supabase Auth logs for OTP error |
| `/invite` shows "No valid invite session found" | Session not established — token exchange failed silently | Check `/auth/callback` function logs; try in a fresh incognito window |
| `acceptInviteAction` fails with `session-expired` | Session was lost between `/invite` load and form submission | Re-invite; check if browser is blocking cookies |
| `POST /api/invite` returns `409` | Athlete email already in Supabase Auth (registered or previously invited) | Athlete can sign in directly at `/login` |
| `POST /api/invite` returns `401` | Coach is not authenticated when making the call | Confirm coach session cookie; check middleware logs |
| Athlete lands at `/coach` after signup | `role` was set incorrectly; `app_metadata.role` is `"coach"` | Check `acceptInviteAction` — it should hardcode `role: "athlete"` |
| `/app` redirects back to `/login` after signup | `app_metadata.role` not set; middleware denies access | Check `athlete_profiles` upsert succeeded; check `app_metadata` in Supabase Auth |

### Rate-Limit-Safe Final Invite Plan

Use this plan when Supabase Auth invite email limits are active. It validates the
same secure invite flow without repeatedly calling `inviteUserByEmail`.

| Step | Action | Expected result |
|------|--------|-----------------|
| 1 | Stop live retries once `/api/invite` reports provider failure and logs indicate `email rate limit exceeded` | No further email invite calls are made during cooldown |
| 2 | Keep `/api/invite` UI/API verification to one confirmation call after cooldown only | Rate-limit pressure stays low |
| 3 | Generate one admin invite link locally: `node scripts/generate-invite-link.mjs --email <athlete-email> --coach-id <coach-uuid>` | Script prints a one-time invite URL (email is not sent) |
| 4 | Open the generated link in a fresh browser session and complete `/invite` form | `acceptInviteAction` runs with invite session and redirects to `/app` |
| 5 | Verify Auth + DB writes: `app_metadata.role=athlete`, `invited_by_coach_id`, `profiles`, `athlete_profiles`, team link | Invite acceptance succeeds without bypassing auth/RLS checks |
| 6 | Record evidence and mark email-delivery validation as deferred until quota resets | Launch checklist remains auditable |

### Result

| | |
|-|-|
| **Outcome** | ☐ PASS &nbsp;&nbsp; ☐ FAIL &nbsp;&nbsp; ☐ BLOCKED |
| **Date/Time** | |
| **Tester** | |
| **Notes** | |

---

## Signoff

### All Flows Passed

| | |
|-|-|
| **Tester** | |
| **Date** | |
| **Environment / commit SHA** | |
| **Stripe mode used** | ☐ Test &nbsp;&nbsp; ☐ Live |
| **Sign-off statement** | All three flows (upload, checkout, invite/auth) passed end-to-end. The product is ready for the founding cohort beta. |

---

### Failure Found — Blocking Launch

Use this section if any flow returns FAIL and must be resolved before coach onboarding.

| Flow | Step that failed | Failure description | Owner | Resolution target |
|------|-----------------|---------------------|-------|-------------------|
| | | | | |

**Gate status: BLOCKED — do not onboard coaches until resolved.**

---

### Failure Found — Non-Blocking (Fast Follow)

Use this section if a flow returned FAIL but the failure does not prevent the core
coach workflow from functioning.

| Flow | Step that failed | Failure description | Workaround | Resolution target |
|------|-----------------|---------------------|-----------|------------------|
| | | | | |

**Gate status: CONDITIONAL PASS — document workaround clearly before onboarding.**

---

## Known Gaps That Cannot Be Fully Verified Here

The following are real and tracked but require ops or product work beyond this
verification run. Do not let them block a conditional pass.

| Gap | Impact | Tracking |
|-----|--------|---------|
| Video review by coach — coach cannot currently watch the athlete's uploaded video clip | Medium — coach can score without watching; beta coaching will rely on in-person observation | B-02 backlog |
| Async CV pipeline — analysis runs synchronously on the server; long videos may hit function timeouts | Low for short clips (< 30s); risk increases with longer files | B-06 |
| No email delivery confirmation — no audit log of which invite emails were delivered vs. bounced | Low for founding cohort (small volume, known contacts) | Backlog |
| `billing_customers` FK constraint risk — if `profiles` row is missing when webhook fires, upsert may fail silently | Very low — profile is written at signup before checkout is reachable | Monitoring: watch Supabase logs post-launch |
| Unauthenticated checkout — coach who checks out from the marketing page before signing in will not get auto-linked | Low — founding cohort is pre-onboarded; manual `billing_customers` insert is the fallback | B-04 notes |
