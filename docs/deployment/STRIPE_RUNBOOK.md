# Vanta — Stripe Integration Runbook

> **Scope:** Closed-beta production-readiness for self-serve coach checkout.  
> **SDK:** `stripe@^22` (resolved `22.0.0` in lockfile)  
> **Webhook endpoint:** `POST /api/webhooks/stripe`  
> **Checkout endpoint:** `POST /api/billing/checkout`

---

## Table of contents

1. [Blocking issues (resolved)](#1-blocking-issues-resolved)
2. [Required environment variables](#2-required-environment-variables)
3. [Local webhook setup (Stripe CLI)](#3-local-webhook-setup-stripe-cli)
4. [Production webhook setup (Stripe dashboard)](#4-production-webhook-setup-stripe-dashboard)
5. [Smoke test checklist](#5-smoke-test-checklist)
6. [Architecture notes](#6-architecture-notes)
7. [Known gaps / future work](#7-known-gaps--future-work)

---

## 1. Blocking issues (resolved)

The following issues were found and patched during the April 2026 audit.

### 1.1 Webhook returned 200 on Supabase write failures ✅ Fixed

**Previous behaviour:** Every webhook handler branch caught DB errors with
`console.error(…)` but still returned `HTTP 200`. Stripe treats 200 as
successful delivery and never retries.

**Impact:** A transient Supabase outage during `checkout.session.completed`
would silently drop the subscription linkage. Coach would see no active
subscription despite having paid.

**Fix applied** (`src/app/api/webhooks/stripe/route.ts`): Each DB operation
now returns `HTTP 500` on error so Stripe retries with exponential back-off
(up to 3 days, configurable in Dashboard → Developers → Webhooks → Retry
settings).

All write operations are naturally idempotent (upsert with `onConflict:
"profile_id"`, or `UPDATE … SET status = <fixed value>`), so re-delivery of
the same event is safe.

### 1.2 No invoice.payment_failed handler ✅ Fixed

**Previous behaviour:** A failed renewal charge (expired card, insufficient
funds) was not handled. The subscription row in `billing_customers` would
remain `active` indefinitely even after Stripe flagged the account delinquent.

**Fix applied:** Added `invoice.payment_failed` handler that sets
`subscription_status = "inactive"`. Stripe continues its dunning retries;
if a later attempt succeeds, `customer.subscription.updated` fires and
restores the row to `active`.

### 1.3 No idempotency key on checkout session creation ✅ Fixed

**Previous behaviour:** Double-clicks or network retries from the
`CheckoutButton` could create multiple Stripe checkout sessions per coach.

**Fix applied** (`src/app/api/billing/checkout/route.ts`): Authenticated
requests now pass `idempotencyKey: "checkout-<profileId>-<planKey>"` to
`stripe.checkout.sessions.create()`. Stripe returns the existing session
(not a new one) for up to 24 hours.

Anonymous requests (no `client_reference_id`) do not get an idempotency key
because there is no stable identifier — acceptable for closed beta where
all coaches authenticate before checkout.

### 1.4 customer.customer object expansion guard ✅ Fixed

Stripe can expand the `customer` field into a full object when you use
expand params. The old code assumed it was always a string and passed the
whole object to `.eq()`. The patched code uses:

```typescript
const customerId =
  typeof subscription.customer === "string"
    ? subscription.customer
    : subscription.customer.id;
```

---

## 2. Required environment variables

All four Stripe vars must be set **together** for end-to-end self-serve
checkout. Missing any one of them has different failure modes.

| Variable | Tier | Where used | Missing impact |
|----------|------|-----------|----------------|
| `STRIPE_SECRET_KEY` | **REQUIRED-PROD** (for billing) | `POST /api/billing/checkout`, `POST /api/webhooks/stripe` | Checkout → 503; Webhook → 503 |
| `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` | **REQUIRED-PROD** (for billing) | `POST /api/billing/checkout` | Checkout → 503 even if secret key is set |
| `STRIPE_WEBHOOK_SECRET` | **REQUIRED-PROD** (for billing) | `POST /api/webhooks/stripe` | Every webhook delivery → 400 (signature check fails); subscription state never written to DB |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | **OPTIONAL-CB** | `src/modules/billing/plans.ts` readiness check | Readiness reports `warn`; current `CheckoutButton` does not use Stripe.js so checkout still works |

**Readiness check:** `GET /api/internal/readiness` (or visit `/internal/readiness`)
shows live status of all four vars.

### How to obtain each value

#### `STRIPE_SECRET_KEY`
1. Stripe Dashboard → **Developers → API keys**
2. Use **Secret key** (`sk_live_…` for production, `sk_test_…` for staging)
3. Never commit; never add `NEXT_PUBLIC_` prefix

#### `STRIPE_PRICE_FOUNDING_COACH_MONTHLY`
1. Stripe Dashboard → **Products → Founding Coach Beta**
2. Copy the **Price ID** for the `$149/mo` monthly recurring price (`price_…`)
3. This is a `price_…` ID, not a product ID

#### `STRIPE_WEBHOOK_SECRET`
Follow §3 (local) or §4 (production) below. The secret begins with `whsec_`.

#### `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
1. Stripe Dashboard → **Developers → API keys**
2. Use **Publishable key** (`pk_live_…` / `pk_test_…`)
3. This one **may** have the `NEXT_PUBLIC_` prefix — it's safe in the browser

### Vercel env var setup

```
Dashboard → Your project → Settings → Environment Variables

Variable                              Environments
────────────────────────────────────  ──────────────────────────────
STRIPE_SECRET_KEY                     Production, Preview
STRIPE_PRICE_FOUNDING_COACH_MONTHLY   Production, Preview
STRIPE_WEBHOOK_SECRET                 Production, Preview
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY    Production, Preview
```

After adding, redeploy (Vercel → Deployments → Redeploy most recent).

---

## 3. Local webhook setup (Stripe CLI)

Use the Stripe CLI to forward live/test events to your local dev server.

### Prerequisites

```bash
# macOS / Linux
brew install stripe/stripe-cli/stripe

# Windows (PowerShell — requires Scoop)
scoop bucket add stripe https://github.com/stripe/scoop-stripe-cli.git
scoop install stripe

# Or download the binary: https://stripe.com/docs/stripe-cli
stripe --version   # should print stripe version X.Y.Z
```

### Step-by-step

```bash
# 1. Authenticate with your Stripe account
stripe login

# 2. Start your Next.js dev server in a separate terminal
npm run dev

# 3. Forward events to the local webhook route
stripe listen --forward-to localhost:3000/api/webhooks/stripe

# The CLI prints the webhook signing secret — copy it:
#   > Ready! Your webhook signing secret is whsec_xxxxxxxxxxxxxxxxxxxx
#
# 4. Set it in .env.local
# STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxxxxxxxxx

# 5. In a third terminal, trigger a test event
stripe trigger checkout.session.completed
stripe trigger customer.subscription.updated
stripe trigger customer.subscription.deleted
stripe trigger invoice.payment_failed
```

**Important:** The `whsec_…` printed by `stripe listen` is a **local** secret
that changes each session. Never use it in Vercel. Get the production secret
from the Dashboard endpoint (§4).

---

## 4. Production webhook setup (Stripe dashboard)

### Add the endpoint

1. Stripe Dashboard → **Developers → Webhooks → Add endpoint**
2. **Endpoint URL:** `https://your-domain.com/api/webhooks/stripe`
3. **API version:** Match the version in `package.json` (Stripe SDK `22.0.0` targets the version at time of install — leave as default unless you need to pin)
4. **Events to send** — select exactly these four:

   | Event | Why |
   |-------|-----|
   | `checkout.session.completed` | Creates the `billing_customers` row; links Stripe customer to coach profile |
   | `customer.subscription.updated` | Keeps subscription status in sync on plan change, pause, or dunning recovery |
   | `customer.subscription.deleted` | Marks subscription `inactive` on cancellation |
   | `invoice.payment_failed` | Marks subscription `inactive` when a renewal charge fails |

5. Click **Add endpoint**

### Copy the signing secret

1. Click on the newly created endpoint
2. Under **Signing secret**, click **Reveal**
3. Copy the value (starts with `whsec_`)
4. Set it as `STRIPE_WEBHOOK_SECRET` in Vercel (see §2)

### Verify delivery

After a real checkout, the Stripe Dashboard shows each attempt under
**Developers → Webhooks → [your endpoint] → Recent deliveries**.

- `200` or `{ received: true }` = success
- `500` = Stripe will retry (expected on transient DB failures)
- `400` = signature mismatch — wrong `STRIPE_WEBHOOK_SECRET`

---

## 5. Smoke test checklist

Run these after deploying to production (or on staging with test-mode keys).

### Prerequisites

- All four Stripe env vars set in Vercel
- Supabase `billing_customers` table accessible (check `/internal/readiness`)
- A Stripe test-mode price ID in `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` (for staging)

### A. Checkout session creation

```
Goal: Verify the checkout URL is returned and Stripe session is created.
```

1. Log in as a coach account on the app
2. Click **Get Started** / **Subscribe** on the marketing or beta page
3. The browser should redirect to `https://checkout.stripe.com/c/pay/cs_test_…`
4. **Pass:** Stripe-hosted checkout page loads with the Founding Coach Beta plan at $149/mo

**Manual API test (curl):**
```bash
curl -X POST https://your-domain.com/api/billing/checkout \
  -H "Content-Type: application/json" \
  -d '{"plan":"founding-coach-beta-monthly"}' \
  -b "your-session-cookie=value"
# Expect: {"url":"https://checkout.stripe.com/..."}
# Unauthenticated (no cookie): url still returned, but no client_reference_id
#   → webhook will log a warning; manual DB link required
```

### B. Successful payment flow

```
Goal: Completing payment creates the billing_customers row in Supabase.
```

1. On the Stripe checkout page, use test card **4242 4242 4242 4242** (any future date, any CVC)
2. Complete the purchase
3. Browser should redirect to `/checkout/success`
4. In Supabase Dashboard → Table Editor → `billing_customers`:
   - Row exists with the coach's `profile_id`
   - `subscription_status = "active"`
   - `external_customer_id = "cus_…"`
   - `plan_key = "founding-coach-beta-monthly"`

**Pass criteria:** Row is present within 5 seconds of redirect.

### C. Webhook receipt

```
Goal: Stripe Dashboard shows successful delivery.
```

1. Stripe Dashboard → **Developers → Webhooks → [your endpoint]**
2. **Recent deliveries** shows `checkout.session.completed` with HTTP 200
3. No 400 or 5xx on the first delivery attempt

**Pass criteria:** At least `checkout.session.completed` shows `200` in
Recent Deliveries.

### D. Subscription state update (cancellation)

```
Goal: Cancelling or modifying a subscription updates the DB.
```

1. In Stripe Dashboard → **Customers → [test customer] → Subscriptions**
2. Cancel the subscription immediately
3. Check `billing_customers` row: `subscription_status` should flip to `"inactive"`
4. Stripe Dashboard shows `customer.subscription.deleted` delivered with `200`

**Pass criteria:** Row updated within 30 seconds of cancellation.

### E. Failed payment behavior

```
Goal: A declined renewal charge marks the subscription inactive.
```

1. In Stripe Dashboard → **Customers → [test customer] → Subscriptions**
2. Update the payment method to test card **4000 0000 0000 0341** (always declines)
3. Create a test invoice (Dashboard → **Billing → Invoices → Create**) or wait
   for the renewal cycle, or use the Stripe CLI:

   ```bash
   stripe trigger invoice.payment_failed
   ```

4. Check `billing_customers`: `subscription_status = "inactive"`
5. Stripe Dashboard shows `invoice.payment_failed` delivered with `200`

**Pass criteria:** Row is `inactive`; Stripe's dunning retries continue. When
a later retry succeeds, `customer.subscription.updated` fires and restores
`active` status.

### F. Idempotency guard (double-click)

```
Goal: Two rapid POST requests to /api/billing/checkout create only one Stripe session.
```

```bash
# Run two checkout requests in parallel (same authenticated session)
curl -X POST https://your-domain.com/api/billing/checkout \
  -H "Content-Type: application/json" \
  -d '{"plan":"founding-coach-beta-monthly"}' \
  -b "session=…" &
curl -X POST https://your-domain.com/api/billing/checkout \
  -H "Content-Type: application/json" \
  -d '{"plan":"founding-coach-beta-monthly"}' \
  -b "session=…"
```

**Pass criteria:** Both responses return the **same `url`** (same `cs_…` session ID).
Stripe Dashboard shows only one session created.

---

## 6. Architecture notes

### Data flow

```
Coach browser
  │
  ├─ POST /api/billing/checkout
  │    ├─ Validates plan key
  │    ├─ Resolves profile_id (Supabase auth)
  │    ├─ stripe.checkout.sessions.create() [idempotencyKey per profile+plan]
  │    └─ Returns { url: "https://checkout.stripe.com/..." }
  │
  └─ Redirects to Stripe-hosted checkout
         │
         └─ Stripe (payment processed)
                │
                ├─ checkout.session.completed → POST /api/webhooks/stripe
                │    └─ billing_customers.upsert(profile_id, status: "active")
                │
                ├─ customer.subscription.updated → POST /api/webhooks/stripe
                │    └─ billing_customers.update(status)
                │
                ├─ customer.subscription.deleted → POST /api/webhooks/stripe
                │    └─ billing_customers.update(status: "inactive")
                │
                └─ invoice.payment_failed → POST /api/webhooks/stripe
                     └─ billing_customers.update(status: "inactive")
```

### Webhook reliability

| Scenario | Behaviour |
|----------|-----------|
| Supabase write succeeds | Returns 200; Stripe marks delivered |
| Supabase write fails (transient) | Returns 500; Stripe retries with back-off |
| Supabase write fails (permanent) | Stripe retries for up to 3 days; alert fires in Dashboard |
| Duplicate event (Stripe re-delivery) | Upsert / fixed-value UPDATE is safe to replay |
| Invalid signature | Returns 400; Stripe does not retry (expected for MITM attempts) |

### Subscription status mapping

| Stripe status | `billing_customers.subscription_status` |
|--------------|----------------------------------------|
| `active` | `"active"` |
| `trialing` | `"inactive"` (closed beta has no trial period) |
| `past_due` | `"inactive"` (invoice.payment_failed fires separately) |
| `canceled` | `"inactive"` (subscription.deleted fires) |
| `unpaid` | `"inactive"` |

---

## 7. Known gaps / future work

These are **not blocking** for closed beta but should be addressed before
public launch.

### 7.1 Customer Portal (subscription self-service)

No `/api/billing/portal` route exists. Coaches cannot update payment methods
or cancel subscriptions through the app — they must email support.

**Recommendation:** Add a Stripe Billing Portal session endpoint:

```typescript
// src/app/api/billing/portal/route.ts
const session = await stripe.billingPortal.sessions.create({
  customer: billingCustomer.external_customer_id,
  return_url: `${appUrl}/dashboard`,
});
return NextResponse.json({ url: session.url });
```

Enable the Billing Portal in Stripe Dashboard → **Settings → Billing →
Customer portal**.

### 7.2 No entitlement enforcement

`billing_customers.subscription_status` is written by the webhook but **not
read** by any coach route or middleware guard. Any coach can access the
product regardless of payment status.

For closed beta this is intentional (manual onboarding). Before public launch,
add a middleware check or server component gate that reads the subscription
status and redirects inactive coaches to a paywall.

### 7.3 Event deduplication store

Stripe guarantees at-least-once delivery. While all current DB operations are
idempotent, a future non-idempotent operation (e.g. sending a welcome email)
would benefit from a processed-event store:

```sql
CREATE TABLE processed_stripe_events (
  event_id TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ DEFAULT now()
);
```

Check `event.id` against this table before processing, and insert it after.

### 7.4 `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` unused in CheckoutButton

The readiness check reports a `warn` if this key is missing, but
`CheckoutButton` currently uses Stripe-hosted checkout (no Stripe.js on the
client). The key is genuinely optional today. Remove the `warn` or wire up
`loadStripe()` depending on future UI direction.

### 7.5 Anonymous checkout not auto-linked

If a coach starts checkout from the marketing page without being logged in,
`client_reference_id` is omitted. The webhook logs a warning but cannot link
the purchase. The operator must run:

```sql
UPDATE billing_customers
SET profile_id = '<supabase_user_uuid>'
WHERE external_customer_id = 'cus_…';
```

For closed beta, require coaches to log in before checkout (add an auth gate
to `CheckoutButton`) to eliminate this case entirely.
