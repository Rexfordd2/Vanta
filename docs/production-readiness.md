# Vanta — Production Readiness Guide

> Updated: April 7, 2026

This document covers the exact environment variables, migration steps, and
validation procedures required to take Vanta's Stripe billing and analytics
pipeline from "code-complete" to "live in production".

**Closed-beta launch order:** [`closed-beta-launch-runbook.md`](closed-beta-launch-runbook.md).

---

## 1. Required Environment Variables

### 1.1 Stripe Billing

All four variables below must be set in the Vercel dashboard (or equivalent)
before self-serve checkout is active.

| Variable | Where used | Consequence if missing |
|---|---|---|
| `STRIPE_SECRET_KEY` | `POST /api/billing/checkout`, `POST /api/webhooks/stripe` | Checkout returns 503; webhook handler returns 503 |
| `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` | `POST /api/billing/checkout` | Checkout returns 503 even if secret key is present |
| `STRIPE_WEBHOOK_SECRET` | `POST /api/webhooks/stripe` | All Stripe webhook deliveries receive 400 (signature fails) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `CheckoutButton` (client) | Stripe.js cannot be initialised; button is non-functional |

> **Security rule**: `STRIPE_SECRET_KEY`, `STRIPE_PRICE_FOUNDING_COACH_MONTHLY`,
> and `STRIPE_WEBHOOK_SECRET` are server-only vars. They must **never** be
> prefixed with `NEXT_PUBLIC_` — doing so embeds them in the client bundle.

### 1.2 Analytics Ingestion

| Variable | Where used | Consequence if missing |
|---|---|---|
| `NEXT_PUBLIC_ANALYTICS_ENDPOINT` | Client analytics queue flush | Events queue in localStorage only; no historical data persists |
| `SUPABASE_SERVICE_ROLE_KEY` | `POST /api/events`, `POST /api/webhooks/stripe` | Server-side Supabase writes fail; analytics and billing records not stored |

Set `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events` in production. The `/api/events`
route reads `SUPABASE_SERVICE_ROLE_KEY` to write to `analytics_events` via the
service role client — it is never exposed to the browser.

**Ingest abuse guard:** the route applies a **best-effort per-IP rate limit**
(~120 POSTs per minute per **serverless instance**, in-memory). Over limit → **429**
with `Retry-After`. This blunts casual abuse in closed beta but is **not** a
global quota; for public launch, add edge/WAF or a shared store (e.g. Redis / Upstash).

### 1.3 Supabase Core

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 🔴 Yes | Shared between client and server |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 🔴 Yes | Client-safe anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | 🔴 Yes | Server-only; bypasses RLS |

### 1.4 Diagnostics (optional but recommended)

| Variable | Notes |
|---|---|
| `INTERNAL_READINESS_SECRET` | Server-only Bearer token for **`GET /api/internal/readiness`** when set. If unset, that JSON route accepts any caller (dev only). The HTML page **`/internal/readiness`** is gated by admin middleware, not this secret. |

---

## 2. Database Migrations

Apply migrations in order to the production Supabase project:

| # | File | Purpose | Status gate |
|---|---|---|---|
| 1 | `20260406120000_vanta_initial_schema.sql` | Full schema: profiles, sessions, rep_captures, billing_customers, storage buckets | Required for all features |
| 2 | `20260407130000_analytics_events.sql` | `analytics_events` table + indexes | Required for `/api/events` |
| 3 | `20260407150000_storage_delete_policies.sql` | DELETE RLS policies for rep-videos and rep-thumbnails | Required for storage |
| 4 | `20260414000000_write_policies_and_camera_angles.sql` | Adds write-path RLS policies and extends `camera_angle` enum (`front_45`, `rear_45`) | Required for authenticated write flows and angle consistency |

**Fastest path (Supabase SQL editor):**

1. Open your project in the Supabase dashboard.
2. Navigate to **SQL editor**.
3. Paste and run each migration file in the order listed above.

**CLI path** (if you have `supabase` CLI and the DB URL):
```bash
supabase db push \
  --db-url "postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres"
```

---

## 3. Stripe Dashboard Setup

### 3.1 Create a Product and Price

1. Stripe Dashboard → **Products** → **Add product**
2. Name: `Founding Coach Beta`
3. Price: `$149.00 / month` (recurring)
4. Copy the **Price ID** (starts with `price_`) → set as `STRIPE_PRICE_FOUNDING_COACH_MONTHLY`

### 3.2 Register the Webhook Endpoint

1. Stripe Dashboard → **Developers** → **Webhooks** → **Add endpoint**
2. Endpoint URL: `https://your-domain.com/api/webhooks/stripe`
3. Events to listen for:
   - `checkout.session.completed`
   - `customer.subscription.deleted`
   - `customer.subscription.updated`
4. Save → copy the **Signing secret** → set as `STRIPE_WEBHOOK_SECRET`

### 3.3 Test Mode First

- Use **test mode** keys during staging.
- Run a checkout with card `4242 4242 4242 4242`, any future expiry, any CVC.
- Verify the webhook fires and `billing_customers` is updated in Supabase.
- Switch to **live mode** keys only after a successful test.

### 3.4 Wire `client_reference_id` (for profile auto-linking)

The webhook handler reads `session.client_reference_id` to link a checkout to a
coach profile (`billing_customers.profile_id`). Without it, new checkouts are
logged but not linked — manual linking is required.

In `POST /api/billing/checkout`, add the coach's Supabase profile UUID:

```typescript
const session = await stripe.checkout.sessions.create({
  // ...
  client_reference_id: coachProfileId,  // <-- add this
});
```

The profile ID should come from the authenticated user's session, not from the
request body (to prevent spoofing).

---

## 4. Runtime Readiness Diagnostics

A server-side readiness panel is available to **signed-in admin users** at:

```
/internal/readiness
```

(JSON for scripted checks or CI — Bearer gate applies only when the secret is set:)

```bash
curl -H "Authorization: Bearer <INTERNAL_READINESS_SECRET>" \
  https://your-domain.com/api/internal/readiness
```

The panel checks and reports on:

| Check ID | Status if failing | Pass condition |
|---|---|---|
| `supabase_public_env` | **fail** | `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` set |
| `supabase_service_role` | **fail** | `SUPABASE_SERVICE_ROLE_KEY` set |
| `next_public_app_url` | **fail** (missing/invalid), **warn** (localhost) | `NEXT_PUBLIC_APP_URL` set to a non-localhost URL |
| `core_schema` | **fail** | `profiles` + `rep_captures` tables reachable via service role |
| `storage_buckets` | **fail** | `rep-videos` + `rep-thumbnails` buckets exist and reachable |
| `analytics_table` | **fail** | `analytics_events` table reachable via service role |
| `stripe_secret_key` | fail | `STRIPE_SECRET_KEY` set |
| `stripe_price_id` | fail | `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` set |
| `stripe_webhook_secret` | fail | `STRIPE_WEBHOOK_SECRET` set |
| `stripe_publishable_key` | warn | `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` set |
| `analytics_endpoint` | warn | `NEXT_PUBLIC_ANALYTICS_ENDPOINT` set |

Checks in **bold** are critical — `npm run preflight:closed-beta` returns `NO-GO` if any of them fail.

**Security guarantees:**
- The page is a pure Server Component — no diagnostic data reaches the browser
  as JavaScript state.
- Raw secret values are never returned — only boolean presence flags and
  human-readable messages.
- Database checks use server-only `SUPABASE_SERVICE_ROLE_KEY` (never in the client bundle).
- When set, `INTERNAL_READINESS_SECRET` is compared server-side for the JSON route only;
  it is never exposed to the browser.

---

## 5. Validation Steps (Pre-Launch)

Run these steps in order before going live:

```bash
# 1. Apply all migrations
#    (Supabase SQL editor or supabase db push)

# 2. Set all required env vars in Vercel dashboard

# 3. Deploy to Vercel preview branch
vercel

# 4. Hit the readiness endpoint
curl -H "Authorization: Bearer <INTERNAL_READINESS_SECRET>" \
  https://your-preview-url.vercel.app/api/internal/readiness
# Expected: { "overall": "ok", ... }

# 5. Verify analytics table
#    After setting NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events,
#    open the app, perform any action (e.g. page load), then:
#    SELECT count(*) FROM analytics_events;
#    in the Supabase SQL editor — expect > 0.

# 6. Run Stripe test checkout
#    Open /beta, click "Get Started", complete with test card 4242 4242 4242 4242
#    Check Stripe dashboard — event should appear
#    Check Supabase billing_customers table — record should be upserted

# 7. Promote to production
vercel --prod
```

---

## 6. Ongoing Monitoring

After launch, check these signals daily:

- `analytics_events` table row count (growing = events ingesting)
- `billing_customers` table (new subscriptions appearing after checkouts)
- Stripe webhook logs (no failures in delivery)
- Vercel function logs for `[api/events]` or `[webhooks/stripe]` errors
- `/internal/readiness` (admin session) — re-run after any env var change or deployment

---

## 7. Secret Handling Summary

| Variable | Client-safe? | Reason |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ Yes | Anon-accessible; no privilege |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ Yes | Scoped to RLS-permitted ops |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | ✅ Yes | Designed for browser use |
| `NEXT_PUBLIC_ANALYTICS_ENDPOINT` | ✅ Yes | Just a URL path |
| `NEXT_PUBLIC_DEMO_MODE` | ✅ Yes | Feature flag only |
| `SUPABASE_SERVICE_ROLE_KEY` | ❌ No | Bypasses RLS — server-only |
| `STRIPE_SECRET_KEY` | ❌ No | Full Stripe API access |
| `STRIPE_WEBHOOK_SECRET` | ❌ No | Signature verification |
| `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` | ❌ No | Contains billing intent |
| `INTERNAL_READINESS_SECRET` | ❌ No | Bearer token for JSON readiness API when set |
