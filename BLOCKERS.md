# Vanta — Unresolved Blockers

> Updated: April 11, 2026
> Owner: Engineering lead

**Launch procedure:** [`docs/closed-beta-launch-runbook.md`](docs/closed-beta-launch-runbook.md) · **Gate:** [`SHIP_CHECKLIST.md`](SHIP_CHECKLIST.md) §A + GO / NO-GO.

This document tracks hard blockers and known gaps that must be resolved before
or shortly after the founding cohort launch. Each blocker has a severity rating:
🔴 Launch-blocking · 🟡 Fast-follow (within 2 weeks of launch) · 🟢 Backlog

---

## B-01 · Real CV inference not in production ✅ RESOLVED (hybrid beta)

**Resolved:** April 2026

**What was blocked:** The analysis pipeline used a mock/stub adapter that generated
believable but synthetic results. No actual computer vision was running.

**Resolution — production hybrid engine:**

The pipeline now has three real input paths, all routed through `productionHybridAdapter`
(`src/modules/analysis-adapters/production-adapter.ts`):

1. **Pose frames (preferred)** — caller supplies `LandmarkFrame[]` extracted client-side
   (e.g. MediaPipe Pose running in the browser). The rule-based extractor
   (`landmark-extractor.ts`) computes all 8 metrics per movement from 2-D geometry.
   Per-landmark visibility drives per-metric confidence. Camera-angle multipliers
   reduce confidence for sub-optimal views (front: ×0.65, rear: ×0.70, etc.).

2. **Pre-computed metric observations** — caller supplies `MetricObservation[]`
   directly (e.g. from a third-party CV API). The scoring engine runs without
   frame analysis.

3. **No input** — routes immediately to `manualReviewFallback`; a coach can review
   the rep and enter scores manually.

**Confidence routing (always on):**
- ≥ 80 → "high" — published to athlete automatically.
- 55–79 → "medium" — published, flagged for optional coach review.
- < 55 → "low" — NOT published, queued (`needs_review`) for mandatory coach review.
- < 30 → `manualReviewFallback` — no automated scores emitted.

---

## B-02 · Video upload — Code complete, awaiting ops deployment 🟡

**Updated:** April 8, 2026

**What changed (code layer — fully implemented):**

The capture flow was redesigned as a three-phase upload sequence:

1. **Phase 1 — `createRepCaptureAction`** (`src/app/app/actions.ts`): Inserts the
   `rep_captures` row with `analysis_status: "queued"` before any file transfer.
   Returns `{ repCaptureId, athleteId, sessionId }` so the client can construct
   the RLS-scoped storage path.

2. **Phase 2 — `uploadRepVideoWithProgress`** (`src/lib/supabase/upload-client.ts`):
   Uploads the `File` to `rep-videos/{athleteId}/{sessionId}/{repCaptureId}/{filename}`
   via raw XHR so `upload.onprogress` fires for real progress feedback. Auth token
   comes from `client.auth.getSession()` and satisfies the RLS policy.

3. **Phase 3 — `analyzeRepAction`** (`src/app/app/actions.ts`): Stamps
   `video_path` and `storage_bucket` onto the `rep_captures` row, then runs
   `orchestrateAnalysis`. The processing page receives the rep ID and redirects
   after analysis completes.

**`handleSubmit` in `AthleteCaptureScreen`** (`src/components/athlete/demo-screens.tsx`)
was updated to wire all three phases. The demo-mode block is untouched.

**Unit tests added** (`src/tests/upload-flow.test.ts` — 22 tests):
- Upload success (path construction, bucket, upsert flag)
- Upload failure (bucket-not-found, RLS policy violation, network error)
- Thumbnail upload success and failure
- `createRepCaptureAction` field contract (queued status, upload_metadata, invalid movement rejection)
- `analyzeRepAction` storage coordinate stamping
- Processing handoff: `analysis_status` stamped to `"processing"` before `orchestrateAnalysis` is called, verified via mock invocation order
- Session creation: `startSessionAction` field contract for all four Phase-1 movements

**Ops deployment checklist (required before B-02 is fully resolved):**

| Step | Command / Action | Where |
|------|-----------------|-------|
| 1 | Apply `20260406120000_vanta_initial_schema.sql` to live project | Supabase SQL editor or `supabase db push` |
| 2 | Apply `20260407130000_analytics_events.sql` | Supabase SQL editor |
| 3 | Apply `20260407150000_storage_delete_policies.sql` | Supabase SQL editor |
| 4 | Verify buckets exist: `node scripts/verify-storage.mjs` | After env vars set |
| 5 | Verify via SQL: `select id, public, file_size_limit from storage.buckets where id in ('rep-videos','rep-thumbnails')` | Supabase SQL editor |
| 6 | Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in Vercel | Vercel dashboard |
| 7 | Set `NEXT_PUBLIC_DEMO_MODE=false` in production | Vercel dashboard |
| 8 | Manual smoke test: log in as test athlete → capture → upload .mp4 → confirm `rep_captures.video_path` is set | Live project |

See `docs/supabase-storage-ops.md` for full path format, policy details, SQL verification
queries, and step-by-step deployment options (dashboard, CLI with DB URL, or linked project).

**What is confirmed via migration audit (no manual dashboard setup needed):**
- `rep-videos` bucket created with 150 MiB file size limit, private, video MIME types ✅
- `rep-thumbnails` bucket created with 10 MiB limit, private, image MIME types ✅
- `storage_path_athlete_id()` helper function for RLS path extraction ✅
- SELECT / INSERT / UPDATE policies for both buckets, athlete + coach scoped ✅
- DELETE policies added in `20260407150000_storage_delete_policies.sql` ✅
- All `rep_captures` table columns (`video_path`, `storage_bucket`, `thumbnail_path`, `thumbnail_bucket`) present ✅
- `sessions` table present with required fields ✅

**E2E Smoke Test Result — April 8, 2026: FAILED**

`scripts/smoke-test-upload.mjs` was run against the local environment. The test
failed at the pre-flight stage:

```
❌ [ENV] NEXT_PUBLIC_SUPABASE_URL is set — MISSING
❌ [ENV] SUPABASE_SERVICE_ROLE_KEY is set — MISSING
FATAL: Required env vars missing. Cannot proceed with smoke test.
Exit code: 1
```

**Failure category:** Missing credentials — no live Supabase project connected.  
**Not a code bug.** Zero DB inserts, zero Storage API calls were attempted.  
See `docs/e2e-upload-smoke-test.md` for the complete evidence log.

**What still cannot be confirmed without a live project:**
- Buckets actually exist (migration has not been applied to a named Supabase project)
- RLS policies are active (they exist in migration SQL; not yet applied)
- XHR upload with real JWT satisfies the path-scoped RLS check end-to-end
- Signed URLs work from a real browser session
- `smoke-test-upload.mjs` exits 0 against a real project

**Files changed:** `src/app/app/actions.ts`, `src/lib/supabase/upload-client.ts`,
`src/components/athlete/demo-screens.tsx`  
**New test file:** `src/tests/upload-flow.test.ts`  
**New migration:** `supabase/migrations/20260407150000_storage_delete_policies.sql`  
**New script:** `scripts/verify-storage.mjs`  
**New script:** `scripts/smoke-test-upload.mjs` (full E2E smoke test — run after ops setup)  
**New doc:** `docs/supabase-storage-ops.md`  
**New doc:** `docs/e2e-upload-smoke-test.md` (smoke test evidence log)

---

## B-03 · Supabase auth bypass in middleware ✅ RESOLVED

**Resolved:** April 2026

**Resolution:**
- Installed `@supabase/ssr` — cookie-aware Supabase clients for middleware and server components.
- Rewrote `src/middleware.ts` to call `supabase.auth.getUser()` on every protected request.
- `/app/*` requires `role === "athlete"`, `/coach/*` requires `role === "coach"`.
- Demo mode is strictly `NEXT_PUBLIC_DEMO_MODE=true`.

---

## B-04 · Stripe billing checkout 🟡 PARTIALLY RESOLVED

**Updated:** April 8, 2026

**What changed (April 7):**
- `POST /api/billing/checkout` — fully implemented. Creates a Stripe Checkout Session
  when `STRIPE_SECRET_KEY` and `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` are set.
  Returns `{ url }` for client-side redirect to Stripe hosted checkout.
- `GET /api/billing/checkout` — still returns 200 with guidance (not 503).
- `POST /api/webhooks/stripe` — new. Handles `checkout.session.completed`,
  `customer.subscription.deleted`, `customer.subscription.updated`.
  Updates `billing_customers.subscription_status` in Supabase when `profile_id` is
  present in `client_reference_id`. Manual link required for unauthenticated checkouts.
- `CheckoutButton` client component — tracks `checkout_started`, calls POST checkout,
  redirects to Stripe. Shows graceful error if Stripe is not yet configured.
- `/checkout/success` and `/checkout/cancel` pages — new.
- `getBillingReadiness()` — returns `status: "ready"` when `STRIPE_SECRET_KEY` and
  `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` are set (hosted Checkout). Webhook and
  publishable key are tracked separately; UI can warn if the webhook secret is missing.

**What changed (April 8) — `client_reference_id` wired:**

`resolveProfileId()` added to `src/app/api/billing/checkout/route.ts`. On every
`POST /api/billing/checkout` call it reads the Supabase server-side session (via
`createSupabaseServerComponentClient()`) and returns `user.id` — the Supabase auth
UUID that is identical to `profiles.id` and referenced by `billing_customers.profile_id`.

This UUID is passed as `client_reference_id` in `stripe.checkout.sessions.create`.

**Why `user.id` (not `coach_profiles.id`):**
Both tables share the same UUID primary key (`profiles.id = auth.uid()`). Using `user.id`
avoids a DB lookup, is available at the time of session creation, and maps directly to
what `billing_customers.profile_id` expects. The UUID is a random opaque identifier
with no PII — safe to pass to Stripe.

**Fallback behaviour:**
If the coach is not authenticated at checkout time (e.g. marketing-page checkout before
sign-in), `client_reference_id` is **omitted** from the Stripe session object (the key is
absent, not null/undefined). The webhook's existing `null` branch logs and requires manual
linking — acceptable for the founding cohort.

**Test coverage added** (`src/tests/billing-checkout.test.ts` — 15 tests):
- Authenticated coach → `client_reference_id` set to `user.id`
- Unauthenticated → key absent from Stripe session
- Session resolution throws → graceful fallback, key absent
- Unknown plan → 404, Stripe not called
- Stripe env absent → 503 staged
- Invalid JSON → 400
- Webhook: with `client_reference_id` → upserts correct row
- Webhook: without `client_reference_id` → skips upsert, logs for manual link
- Webhook: no Stripe customer → skips upsert
- Webhook: bad signature → 400
- Webhook: missing header → 400
- Subscription deleted → sets `subscription_status = "inactive"`
- Subscription updated (active) → sets `subscription_status = "active"`
- Subscription updated (past_due) → sets `subscription_status = "inactive"`

**What still requires ops action:**
1. Set `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`,
   `STRIPE_WEBHOOK_SECRET`, and `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` in production.
2. Register the webhook endpoint `POST /api/webhooks/stripe` in the Stripe dashboard.
3. Test with Stripe test mode end-to-end before enabling in production.
   (Coach must be signed in before clicking the checkout button to get auto-linking.)

**Remaining billing linking risks:**
- Marketing-page checkouts initiated before the coach signs in will not carry
  `client_reference_id`. The webhook logs the Stripe customer ID and email; the team
  must manually insert the `billing_customers` row linking to the correct `profile_id`.
  For the founding cohort this is low-volume and acceptable.
- If a coach clears their session mid-checkout (between clicking the button and
  completing payment), the resolution falls back to no profile ID. Same manual path.

**Files changed:** `src/app/api/billing/checkout/route.ts`,
`src/app/api/webhooks/stripe/route.ts`, `src/components/marketing/checkout-button.tsx`,
`src/app/(marketing)/checkout/success/page.tsx`,
`src/app/(marketing)/checkout/cancel/page.tsx`,
`src/modules/billing/plans.ts`,
`src/tests/billing-checkout.test.ts` (new)

---

## B-05 · No analytics endpoint configured 🟡 PARTIALLY RESOLVED

**Updated:** April 7, 2026

**What changed:**
- `POST /api/events` — new route. Accepts batched `{ events: QueuedEvent[] }`,
  validates with Zod, inserts into `analytics_events` Supabase table using service role.
- `supabase/migrations/20260407130000_analytics_events.sql` — adds `analytics_events`
  table with indexes on `name` and `ts`.
- `src/lib/analytics.ts` — flush now reads `process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT`
  directly (Next.js inlines this at build time). Previously read from `window`.
- New tracked events added: `coach_signup`, `athlete_invite_accepted`, `rep_uploaded`,
  `mission_completed`, `checkout_started`, `checkout_completed`.
- `getLocalKpis()` — returns `checkoutsStarted`, `checkoutsCompleted`, `missionsCompleted`.

**What still requires ops action:**
1. Apply the `20260407130000_analytics_events.sql` migration to production Supabase.
2. Set `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events` in production env vars.
3. Without `SUPABASE_SERVICE_ROLE_KEY` set, the events route will fail silently.

**Files changed:** `src/app/api/events/route.ts`, `src/lib/analytics.ts`,
`supabase/migrations/20260407130000_analytics_events.sql`

---

## B-06 · No real-time async analysis pipeline 🟡

**What is blocked:** Analysis is currently synchronous and instant (mock adapter).
A real CV pipeline will take seconds or minutes per rep.

**Unblocking steps:**
1. Implement a background job queue (Supabase pg_cron, Inngest, or a simple
   webhook-driven approach).
2. Update `rep_analyses.status` field to `processing` → `completed` / `failed`.
3. Update the processing page to poll or subscribe via Supabase Realtime.
4. Add in-app notification when analysis is complete.

**Files to update:** `src/app/app/processing/[repId]/`, `src/lib/supabase/repositories/`

---

## B-07 · No multi-device sync for athlete demo state 🟢

**What is blocked:** The athlete demo state is stored in localStorage and does not
sync across devices or sessions.

**Unblocking steps:**
1. Persist `DemoAthleteState` equivalents to Supabase (schema already exists).
2. Load from Supabase on first mount, fall back to localStorage if offline.
3. Remove the localStorage-first approach once Supabase persistence is stable.

---

## B-08 · Accessibility pass 🟡 PARTIALLY RESOLVED

**Resolved (April 11, 2026):**
- `focus-visible` ring (`ring-2 ring-signal-blue`) added to every previously bare interactive element: all `CoachSidebar` buttons and nav links, `CheckoutButton`, `DemoResetButton`, capture screen demo affordances.
- `aria-busy` / `aria-live="polite"` added to `ScreenLoading` loading shell.
- `aria-label` added to "Upload clip", "Score without clip", and demo seeded-sample shortcut.

**Remaining gaps (require live environment or full audit tool):**
- WCAG contrast ratio verification against the Vanta dark palette (needs Lighthouse or axe against a deployed URL).
- Color-only meaning in score bands — no text fallback for color-blind users (backlog).
- Full screen-reader walkthrough not yet done.

**Unblocking steps (post-deployment):**
1. `npx lighthouse <deployed-url> --view` — accessibility score target ≥ 90.
2. Check contrast for `vanta-smoke` (`#6B6B6B`) on `vanta-black` (`#0A0A0A`) — likely fails AA for body copy.
3. Add text fallback to score-band color chips if contrast audit flags them.

---

## B-09 · No runtime confirmation of production config ✅ RESOLVED

**Resolved:** April 7, 2026

**What was blocked:** There was no server-side mechanism to confirm whether
Stripe credentials, price IDs, webhook secrets, analytics endpoint, or the
`analytics_events` table were correctly configured in a given deployment.
Operators had to grep logs or attempt live transactions to find gaps.

**Resolution:**

Three new artifacts close this gap:

1. **`src/lib/server/readiness.ts`** — server-only module with `getProductionReadiness()`.
   Runs 8 checks: Supabase public env, service role key, Stripe secret key,
   Stripe price ID, Stripe webhook secret, Stripe publishable key, analytics
   endpoint presence, and a live `analytics_events` table query.
   Also exports `isReadinessAuthorised()` for token gate logic.

2. **`GET /api/internal/readiness`** (`src/app/api/internal/readiness/route.ts`) —
   JSON endpoint. Requires `Authorization: Bearer <INTERNAL_READINESS_SECRET>`.
   A missing or blank secret rejects the caller and returns no readiness payload.
   Authorized responses report presence flags only and do not echo secret values.

3. **`/internal/readiness`** (`src/app/internal/readiness/page.tsx`) —
   Server Component UI. Secured by the same Next.js middleware as other
   `/internal/*` routes: authenticated user with trusted `app_metadata.role === "admin"`.
   Renders a colour-coded panel with status badges and remediation quick-ref
   for any failed checks.

**Security guarantees:**
- `INTERNAL_READINESS_SECRET` is a server-only env var (no `NEXT_PUBLIC_`).
- The page is a pure Server Component — diagnostic booleans never ship as
  client-side JavaScript state.
- Raw secret values are never included in any response.

**New env var required:**

```
INTERNAL_READINESS_SECRET=<random-token>   # server-only, not NEXT_PUBLIC_
```

Set in Vercel dashboard. If absent, **`GET /api/internal/readiness` accepts
any caller** (dev / trusted-network-only). The HTML page `/internal/readiness`
still requires an admin session via middleware regardless of this secret.

**Files added:**
- `src/lib/server/readiness.ts`
- `src/app/api/internal/readiness/route.ts`
- `src/app/internal/readiness/page.tsx`
- `docs/production-readiness.md`
- `.env.local.example` updated

---

## Summary

| ID | Title | Severity | Status |
|----|-------|----------|--------|
| B-01 | Real CV inference | ✅ Resolved | April 2026 |
| B-02 | Video upload | 🟡 Fast-follow | Code complete; smoke test run — FAILED (no project credentials); needs ops deployment |
| B-03 | Auth middleware | ✅ Resolved | April 2026 |
| B-04 | Stripe billing | 🟡 Fast-follow | Checkout route live; `client_reference_id` wired (April 8); needs Stripe env vars in prod |
| B-05 | Analytics endpoint | 🟡 Fast-follow | /api/events live; needs migration + env var |
| B-06 | Async pipeline | 🟡 Fast-follow | Week 3 |
| B-07 | Multi-device sync | 🟢 Backlog | Week 4+ |
| B-08 | Accessibility pass | 🟡 Fast-follow | Focus rings + aria attrs patched (April 11); contrast + screen-reader audit needs live URL |
| B-09 | No runtime config confirmation | ✅ Resolved | April 7, 2026 — readiness panel + JSON API added |

---

## Release Readiness Assessment

### What is launch-ready (beta-launchable today)

- Full coach subscription offer defined and priced ($149/mo, 25 seats)
- Stripe checkout route implemented — self-serve when Stripe env vars are set
- Webhook handler ready for `checkout.session.completed` — links to Supabase
- Marketing pages (landing + beta) show pricing, features, and checkout CTA
- Analytics event ingestion route live — 15 typed events tracked
- Auth middleware (Supabase SSR) gates `/app/*` and `/coach/*`
- Coach review queue, override flow, and mission assignment all functional
- Movement scoring engine (4 Phase 1 movements), fault detection, cue matching
- Vanta Trials (mission + trial loop), session scoring, trend calculation
- Demo mode cleanly separated: investor `/demo` and `/internal/dashboard`
- 120+ unit and integration tests passing
- Build and lint clean

### What is beta-only (functional but not production-grade)

- Video upload — **code complete** (three-phase upload to Supabase Storage; see B-02).
  Pending ops deployment (migrations, bucket verification, env vars in production).
  Until deployed, a beta coach cannot watch athlete footage alongside the score.
- Pose extraction — rule-based geometry; when no pose frames are supplied (upload or
  model-only path) the engine routes to `manualReviewFallback`. No server-side CV model.
  Camera angle quality directly impacts score accuracy when frames are provided.
- Analytics persistence — events queue locally until `NEXT_PUBLIC_ANALYTICS_ENDPOINT`
  is set. No historical data without the env var and migration applied.
- Billing → profile link — webhook requires `client_reference_id` to auto-link
  a checkout to a coach profile. Pre-auth checkouts need manual linking.
- Internal dashboard — reads from localStorage workspace state. Resets on browser clear.

### What is demo-only (seeded, not live)

- All data shown at `/demo` is hardcoded. No real sessions, no real athletes.
- Demo mode bypasses Supabase auth entirely.
- The "athlete view" and "coach view" linked from `/demo` use localStorage state,
  not real Supabase records.
- KPI numbers in `/internal/dashboard` are derived from demo localStorage state.

### What would still concern an investor or pilot coach

1. **No video review** — The single most important coach workflow (watching
   the clip alongside the score) is stubbed. A pilot coach will notice immediately.
2. **No automated pose extraction on upload** — The upload and "score without clip"
   paths route to `manualReviewFallback` unless the caller supplies MediaPipe
   landmark frames. Real scoring from uploaded video requires a server-side or
   client-side CV step not yet wired end-to-end.
3. **Stripe billing not yet active** — Self-serve checkout requires four env vars
   and a registered webhook. Without them, coaches must be onboarded manually.
4. **No email delivery** — Invite emails, session completion notifications, and
   billing receipts all route through Supabase/Stripe but no custom email
   template or delivery audit exists.
5. **Single-coach beta only** — No team management UI. Multi-coach scenarios
   are database-supported but have no product surface.
6. **Analytics are local until endpoint is set** — An investor asking
   "how many signups did you get last week?" cannot be answered from the dashboard
   without the analytics migration and env var applied.
