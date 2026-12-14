# Vanta — Launch Checklist

> Status: Pre-launch beta (founding coach cohort)
> Updated: April 7, 2026

**Release gate for closed beta:** [`SHIP_CHECKLIST.md`](SHIP_CHECKLIST.md) **§A** and **GO / NO-GO**.  
**Operator execution order:** [`docs/closed-beta-launch-runbook.md`](docs/closed-beta-launch-runbook.md).

Use this document for granular historical gates. Mark items with ✅ when
confirmed. Items marked 🔴 are blocking. Items marked 🟡 are important but can
follow in a fast-follow patch.

---

## 1. Infrastructure

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 1.1 | Supabase project in production region | 🔴 | Must match `NEXT_PUBLIC_SUPABASE_URL` |
| 1.2 | RLS policies reviewed and enabled on all tables | 🔴 | See `supabase/` migrations |
| 1.3 | Supabase anon key scoped to read-only public ops | 🔴 | |
| 1.4 | Service role key is NOT exposed client-side | 🔴 | Must only be in server-side routes |
| 1.5 | Vercel project linked to correct GitHub branch | 🟡 | |
| 1.6 | All required env vars set in Vercel dashboard | 🔴 | See `.env.local.example` |
| 1.7 | Video/thumbnail storage buckets created in Supabase | 🔴 | Apply `20260406120000_vanta_initial_schema.sql` + `20260407150000_storage_delete_policies.sql` to live project. Verify: `node scripts/verify-storage.mjs` or SQL in `docs/supabase-storage-ops.md`. |
| 1.8 | Storage bucket policies restrict upload to authenticated users | 🔴 | 8 RLS policies across two migrations — SELECT/INSERT/UPDATE/DELETE per bucket, athlete+coach scoped. Verify: `select policyname from pg_policies where tablename='objects' and policyname like 'rep_%'` — expect 8 rows. |
| 1.9 | `analytics_events` table migration applied | 🟡 | `20260407130000_analytics_events.sql` |

---

## 2. Auth & Access Control

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 2.1 | `NEXT_PUBLIC_DEMO_MODE=false` in production | 🔴 | Enables auth gates |
| 2.2 | Middleware `@supabase/ssr` auth implemented and tested | ✅ | JWT validated via `getUser()`, role from trusted `app_metadata` only |
| 2.3 | Invite flow tested end-to-end with a real email | 🟡 | `POST /api/invite` → Supabase admin invite → `/auth/callback` → `/invite` |
| 2.4 | Founding coach accounts pre-created via seed script | 🟡 | `npm run seed:demo` against prod |
| 2.5 | `/internal/*` admin-only in middleware (`app_metadata.role === "admin"`) | 🔴 | No env-based bypass; `user_metadata.role` does not grant admin. Create admin users in Supabase and sign in before visiting `/internal/*` |

---

## 3. Demo Mode

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 3.1 | Demo data seeded in Supabase (catalog, movements, models) | 🟡 | `npm run seed:demo` |
| 3.2 | `seed-demo.mjs` tested against production Supabase URL | 🟡 | |
| 3.3 | `/demo` reachable only when `NEXT_PUBLIC_DEMO_MODE=true` (redirects to `/` when demo mode is off) | ✅ | Never enable demo mode in prod with real data |
| 3.4 | Demo localStorage resets cleanly via reset buttons | ✅ | Tested in dev |
| 3.5 | Investor demo page shows correct scores and narrative | ✅ | See `/demo` |
| 3.6 | Demo banner visible when demo mode is active | ✅ | |
| 3.7 | Demo-mode and production-beta mode are clearly separated in code | ✅ | `FLAGS.demoMode`, middleware, orchestrator |

---

## 4. Product Quality

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 4.1 | All 4 Phase-1 movements score correctly in mock engine | ✅ | Tests pass |
| 4.2 | Low-confidence reps trigger coach review queue | ✅ | `confidenceRating.requiresReview` |
| 4.3 | Coach override updates score, fault, and cue | ✅ | |
| 4.4 | Mission assignment and completion flow tested | ✅ | |
| 4.5 | Athlete retry tracking (retryOfRepId) works | ✅ | |
| 4.6 | Session reward summary shows correct delta and achievement | ✅ | |
| 4.7 | Progress trends calculate correctly across sessions | ✅ | |

---

## 5. Billing

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 5.1 | Founding Coach Beta plan defined ($149/mo, 25 seats) | ✅ | `src/modules/billing/plans.ts` |
| 5.2 | `POST /api/billing/checkout` creates Stripe Checkout Session | ✅ | Needs Stripe env vars to activate |
| 5.3 | `POST /api/webhooks/stripe` handles `checkout.session.completed` | ✅ | Needs webhook registered in Stripe dashboard |
| 5.4 | Checkout success page at `/checkout/success` | ✅ | |
| 5.5 | Checkout cancel page at `/checkout/cancel` | ✅ | |
| 5.6 | `CheckoutButton` shown on beta + landing pages when Stripe is configured | ✅ | Falls back to lead form when not configured |
| 5.7 | `STRIPE_SECRET_KEY` set in production | 🔴 | Required for self-serve checkout |
| 5.8 | `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` set in production | 🔴 | Stripe Price ID for the plan |
| 5.9 | `STRIPE_WEBHOOK_SECRET` set in production | 🔴 | Required for webhook signature verification |
| 5.10 | Webhook endpoint registered in Stripe dashboard | 🔴 | `POST /api/webhooks/stripe` — events: `checkout.session.completed`, `customer.subscription.deleted`, `customer.subscription.updated` |
| 5.11 | End-to-end checkout tested in Stripe test mode | 🟡 | Card: `4242 4242 4242 4242`, any future expiry, any CVC |
| 5.12 | `client_reference_id` wired to coach profile UUID in checkout | ✅ | `resolveProfileId()` in checkout route reads the Supabase auth session server-side and passes `user.id` (= `profiles.id`) as `client_reference_id`. Unauthenticated checkouts omit the field; webhook logs and requires manual link in that case. See `docs/build-log.md` §2026-04-08. |

---

## 6. Analytics

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 6.1 | Analytics module fires events on key actions | ✅ | `src/lib/analytics.ts` — 15 event types |
| 6.2 | `POST /api/events` route live | ✅ | Ingests batched events to `analytics_events` table |
| 6.3 | `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events` set in production | 🔴 | Without this, events queue locally only — no historical data |
| 6.4 | `analytics_events` migration applied to production Supabase | 🔴 | `20260407130000_analytics_events.sql` — without this, `/api/events` returns 500 |
| 6.5 | Internal KPI dashboard accessible at `/internal/dashboard` | ✅ | |
| 6.6 | Events: `coach_signup`, `signup`, `athlete_invite_accepted` | ✅ | |
| 6.7 | Events: `rep_uploaded`, `analysis_completed` | ✅ | |
| 6.8 | Events: `retry_started`, `retry_completed` | ✅ | |
| 6.9 | Events: `mission_completed`, `trial_completed` | ✅ | |
| 6.10 | Events: `checkout_started`, `checkout_completed` | ✅ | |
| 6.11 | Events: `coach_review_completed`, `demo_reset`, `demo_page_viewed` | ✅ | |

---

## 6a. Production Readiness Diagnostics

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 6a.1 | `GET /api/internal/readiness` returns `{ overall: "ok" }` | 🔴 | Run after all env vars + migrations are set. Use `Authorization: Bearer <INTERNAL_READINESS_SECRET>` |
| 6a.2 | `/internal/readiness` page renders all green checks | 🔴 | Sign in as an admin user (same middleware gate as `/internal/dashboard`); no query-token gate |
| 6a.3 | `INTERNAL_READINESS_SECRET` set in Vercel (server-only) | 🟡 | If absent, **only** `GET /api/internal/readiness` is unauthenticated — use only on trusted networks |
| 6a.4 | Readiness re-confirmed after every production env var change | 🟡 | Re-run curl or visit page after any Vercel env update + redeploy |

**Quick check command:**
```bash
curl -H "Authorization: Bearer <INTERNAL_READINESS_SECRET>" \
  https://your-domain.com/api/internal/readiness | jq .overall
# Expected: "ok"
```

---

## 7. Error Handling & Accessibility

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 7.1 | Global error boundary (`app/error.tsx`) renders cleanly | ✅ | |
| 7.2 | 404 page is styled and routes back correctly | ✅ | |
| 7.3 | Empty states shown for no-data athlete and coach views | ✅ | `EmptyState` component |
| 7.4 | Skeleton loaders prevent layout shift on load | ✅ | `Skeleton`, `SkeletonPage` |
| 7.5 | ErrorBoundary wraps key widgets | ✅ | `src/components/ui/error-boundary.tsx` |
| 7.6 | Low-confidence banner shown on athlete result screen | 🟡 | Verify in routing |
| 7.7 | All interactive elements have keyboard focus styles | 🟡 | Audit pass needed |
| 7.8 | Color contrast passes WCAG AA on all text | 🟡 | Run Lighthouse audit |
| 7.9 | Pages use semantic HTML (`main`, `header`, `nav`, etc.) | 🟡 | |
| 7.10 | `aria-label` and `role` on key status elements | 🟡 | |

---

## 8. SEO & Marketing

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 8.1 | Root layout has `title`, `description`, `openGraph` metadata | ✅ | |
| 8.2 | Marketing pages have individual `metadata` exports | ✅ | |
| 8.3 | `robots` allows indexing on public pages | ✅ | |
| 8.4 | `robots` blocks indexing on `/demo`, `/internal/*`, `/app/*`, `/coach/*` | ✅ | |
| 8.5 | `/checkout/success` and `/checkout/cancel` blocked from indexing | ✅ | `robots: { index: false }` |
| 8.6 | `BRAND.url` updated to real production domain | 🔴 | `src/config/brand.ts` |
| 8.7 | OG image created and linked in metadata | 🟡 | Ideally `/opengraph-image.png` |
| 8.8 | Beta signup form submits to Supabase `beta_leads` in prod | 🔴 | Requires real env vars |
| 8.9 | `/privacy` and `/terms` pages are complete and accurate | 🟡 | Review legal copy |

---

## 9. Testing

| # | Check | Status | Notes |
|---|-------|--------|-------|
| 9.1 | `npm run test` passes all unit tests | ✅ | 344 tests, 21 files — Vitest |
| 9.2 | Athlete flow integration tests pass | ✅ | `src/tests/athlete-flow.test.ts` |
| 9.3 | Coach review flow integration tests pass | ✅ | `src/tests/coach-review-flow.test.ts` |
| 9.4 | `npm run build` completes without TypeScript errors | ✅ | 30/30 pages, exit 0 |
| 9.5 | `npm run lint` passes with no errors | ✅ | No ESLint warnings or errors |
| 9.6 | Upload flow tests: success, failure, rep creation, session creation, processing handoff | ✅ | `src/tests/upload-flow.test.ts` — 22 tests |
| 9.7 | Manual E2E: athlete capture → Storage upload → result → retry → session end | 🔴 | Requires live Supabase project with storage buckets deployed |
| 9.8 | Manual E2E: coach review → override → mission assign | 🟡 | |
| 9.9 | Manual E2E: checkout → Stripe test → webhook fires → billing record updated | 🟡 | |

---

## 10. Deployment Steps

```bash
# 1. Set environment variables in Vercel dashboard
# See .env.local.example for required variables
# Required: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
#           SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_DEMO_MODE=false

# 2. Apply Supabase migrations to the live project
#
#    Option A -- Supabase dashboard SQL editor (recommended for first deploy):
#    Paste and run each file in order:
#      supabase/migrations/20260406120000_vanta_initial_schema.sql
#      supabase/migrations/20260407130000_analytics_events.sql
#      supabase/migrations/20260407150000_storage_delete_policies.sql
#
#    Option B -- supabase CLI with direct Postgres URL:
#    supabase db push \
#      --db-url "postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres"
#
#    Note: No supabase/config.toml in this repo. Option A is safest for first deploy.
#    See docs/supabase-storage-ops.md for full details.

# 3. Verify storage buckets and policies
NEXT_PUBLIC_SUPABASE_URL=<prod-url> SUPABASE_SERVICE_ROLE_KEY=<service-role-key> node scripts/verify-storage.mjs
# Expected: all checks pass, probe upload round-trip succeeds, exit 0

# 4. Seed the demo data in production Supabase
NEXT_PUBLIC_SUPABASE_URL=<prod-url> SUPABASE_SERVICE_ROLE_KEY=<service-role-key> DEMO_SEED_PASSWORD=<strong-password> node scripts/seed-demo.mjs

# 5. Register Stripe webhook
# Stripe dashboard -> Webhooks -> Add endpoint
# URL: https://your-domain.com/api/webhooks/stripe
# Events: checkout.session.completed, customer.subscription.deleted, customer.subscription.updated

# 6. Deploy to Vercel
vercel --prod

# 7. Verify the deployment
curl https://your-domain.com/api/health     # Should return 200
# If preview/staging uses demo mode: visit /demo for the investor showcase (prod with DEMO_MODE=false redirects /demo → /)
# Sign in as an admin, then visit /internal/dashboard and /internal/readiness
# Visit /beta to confirm offer + checkout button (or lead form if Stripe not configured)

# 8. Manual storage smoke test (B-02 E2E -- see docs/supabase-storage-ops.md section 6d)
# Login as a test athlete, go to /app/capture, upload a .mp4
# Confirm rep_captures.video_path is set and processing page redirects correctly

# 9. Full product smoke test
# Login with coach.demo@vanta.app / <DEMO_SEED_PASSWORD>
# Submit a rep on the athlete side, verify it appears in the coach review queue
# Test Stripe checkout with a test card (4242 4242 4242 4242)
```

---
## 11. Post-Launch Monitoring

- Monitor Supabase dashboard for auth errors and DB query performance
- Check `/internal/dashboard` daily for KPI trends
- Watch for low-confidence rep accumulation in the review queue
- Review beta signup submissions in `beta_leads` table
- Monitor `analytics_events` table for `checkout_started` → `checkout_completed` conversion
- Collect qualitative feedback from founding coach cohort within 48h

---

## 12. Final Pre-Beta Gate — Live Verification

> **This section is the last gate before any founding coach is onboarded.**
> All three critical flows must be verified against the live (or staging) environment.
> Do not substitute unit test results for live evidence here.

Full procedures, expected results, failure states, and evidence requirements are in
**`docs/live-beta-verification.md`**.

| # | Flow | Verification doc section | Live result | Signed off by |
|---|------|--------------------------|-------------|---------------|
| 12.1 | Athlete rep upload (capture → storage → score) | `docs/live-beta-verification.md` § Flow 1 | ☐ PASS ☐ FAIL ☐ BLOCKED | |
| 12.2 | Coach checkout (Stripe test → webhook → billing row) | `docs/live-beta-verification.md` § Flow 2 | ☐ PASS ☐ FAIL ☐ BLOCKED | |
| 12.3 | Coach invite → athlete signup → `/app` access | `docs/live-beta-verification.md` § Flow 3 | ☐ PASS ☐ FAIL ☐ BLOCKED | |

**Gate rule:** All three must PASS before coach onboarding begins. A CONDITIONAL PASS
(with documented workaround) is acceptable only for non-blocking failures — see the
signoff section of `docs/live-beta-verification.md`.

---

## Founding Cohort Go-Live Checklist

- [ ] Section 12 pre-beta gate complete and signed off in `docs/live-beta-verification.md`
- [ ] 1–3 founding coaches onboarded manually
- [ ] Demo walk-through completed with each coach
- [ ] Coach feedback form / channel set up (Slack, email, or Notion)
- [ ] First week check-in scheduled
- [ ] Bug report process communicated to coaches
- [ ] Stripe webhook tested end-to-end in test mode (evidence in `docs/live-beta-verification.md` § Flow 2)
- [ ] Analytics endpoint confirmed flushing to Supabase
