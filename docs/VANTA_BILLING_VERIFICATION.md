# Vanta Billing Verification (Test Mode Only)

> **Gate:** Keep `NEXT_PUBLIC_BILLING_ENABLED=false` until every checklist item below passes in **Stripe test mode**.  
> **Hard rule:** Never use `sk_live_…`, `pk_live_…`, or live price IDs during initial verification.  
> **Related:** `docs/deployment/STRIPE_RUNBOOK.md` · `src/tests/billing-checkout.test.ts` · `npm run smoke:billing`

---

## 1. Preconditions

| Check | Expected |
|-------|----------|
| `STRIPE_SECRET_KEY` | Starts with `sk_test_` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Starts with `pk_test_` (optional for Hosted Checkout) |
| `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` | Test-mode `price_…` for Founding Coach Beta |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from `stripe listen` (local) or test-mode Dashboard endpoint |
| `NEXT_PUBLIC_BILLING_ENABLED` | **`false`** until this doc is fully green |
| Checkout readiness | `getBillingReadiness()` may report `ready` (env present) while product gate stays off |

Refuse to proceed if any secret key starts with `sk_live_` / `pk_live_`.

Automated guard:

```bash
npm run smoke:billing
```

The smoke script aborts if live-mode keys are detected.

---

## 2. Verification matrix

### 2.1 Checkout session creation

| Step | How | Pass |
|------|-----|------|
| Unit | `vitest` → checkout creates session with plan metadata | Session create called with `metadata.planKey` |
| Manual / smoke | Authenticated coach `POST /api/billing/checkout` with test keys | JSON `{ url }` → `https://checkout.stripe.com/.../cs_test_…` |
| Staged | Missing Stripe env | **503** `{ status: "staged" }` — billing stays commercially off |

### 2.2 Authenticated coach `client_reference_id`

| Step | How | Pass |
|------|-----|------|
| Unit | `billing-checkout.test.ts` | Stripe `sessions.create` receives `client_reference_id = user.id` (Supabase UUID = `profiles.id`) |
| Negative | Unauthenticated checkout | `client_reference_id` omitted; webhook logs manual-link warning |

### 2.3 Stripe webhook signature

| Step | How | Pass |
|------|-----|------|
| Unit | Invalid / missing `stripe-signature` | **400**, no DB writes |
| Local | `stripe listen --forward-to localhost:3000/api/webhooks/stripe` | Deliveries succeed with session `whsec_` |
| Fail open | Wrong secret | Dashboard / CLI shows **400** |

### 2.4 Webhook idempotency

Natural idempotency (no separate processed-events table yet):

- `checkout.session.completed` → `billing_customers` **upsert** on `profile_id`
- `customer.subscription.*` / `invoice.payment_failed` → fixed-value **UPDATE** by `external_customer_id`
- Checkout create uses Stripe idempotency key `checkout-<profileId>-<planKey>` (authenticated)

| Step | How | Pass |
|------|-----|------|
| Unit | Re-deliver same lifecycle events | Same status; upserts safe |
| Manual | Double-click checkout | Same `cs_test_…` URL for 24h |
| Manual | Replay webhook delivery in Dashboard | Second delivery **200**; one `billing_customers` row |

### 2.5 Subscription lifecycle

| Stripe event | App effect | Verify |
|--------------|------------|--------|
| `checkout.session.completed` | Upsert `subscription_status = active`, plan, email, `metadata.stripeSubscriptionId`; coach team bootstrap | Row present |
| `customer.subscription.updated` (`active`) | `active` | Status flip |
| `customer.subscription.updated` (`past_due`) | Stored as **`inactive`** (binary entitlement) | Unit + Dashboard |
| `customer.subscription.deleted` | `inactive` | Cancel in test Dashboard |
| `invoice.payment_failed` | `inactive` | `stripe trigger invoice.payment_failed` |

> **Note:** Vanta does not persist a distinct `past_due` column. Commercial gate treats past_due / canceled / unpaid as inactive. Verify the mapping, not a third status string.

### 2.6 Billing customer record

After successful test checkout, `billing_customers` must contain:

- `profile_id` = coach UUID (`client_reference_id`)
- `provider = stripe`
- `external_customer_id = cus_…`
- `subscription_status = active`
- `plan_key = founding-coach-beta-monthly`
- `billing_email` (test email)
- `metadata.stripeSubscriptionId = sub_…`

### 2.7 Failed webhook visibility

| Signal | Where |
|--------|-------|
| Signature / handler errors | Vercel → Functions → `/api/webhooks/stripe` logs (`[webhooks/stripe] …`) |
| Delivery status | Stripe Dashboard → Developers → Webhooks → Recent deliveries (non-2xx) |
| Missing `client_reference_id` | `console.warn` with manual SQL hint |

Alert owner: treat any sustained **4xx/5xx** webhook streak as SEV-2 billing (see monitoring runbook).

### 2.8 Manual recovery procedure

When checkout completed without `client_reference_id` (anonymous / session loss):

```sql
-- Link Stripe customer to coach profile after verifying identity out-of-band
UPDATE billing_customers
SET
  profile_id = '<supabase_user_uuid>',
  subscription_status = 'active',
  plan_key = 'founding-coach-beta-monthly',
  updated_at = timezone('utc', now())
WHERE external_customer_id = 'cus_…';
```

If no row exists yet:

```sql
INSERT INTO billing_customers (
  profile_id, provider, external_customer_id, subscription_status, plan_key, billing_email, metadata
) VALUES (
  '<supabase_user_uuid>',
  'stripe',
  'cus_…',
  'active',
  'founding-coach-beta-monthly',
  'coach@example.com',
  '{"stripeSubscriptionId":"sub_…"}'::jsonb
);
```

Then confirm coach can open Coach OS and roster seats work. Document the recovery in the incident log.

---

## 3. Local Stripe CLI E2E (test mode)

```bash
# Terminal A
npm run dev

# Terminal B — must be test mode
stripe listen --forward-to localhost:3000/api/webhooks/stripe
# Copy whsec_… into .env.local as STRIPE_WEBHOOK_SECRET

# Terminal C
stripe trigger checkout.session.completed
stripe trigger customer.subscription.updated
stripe trigger customer.subscription.deleted
stripe trigger invoice.payment_failed
```

Complete one real Hosted Checkout with card `4242 4242 4242 4242`, then cancel / past_due paths in the test Dashboard.

---

## 4. Automated suite

```bash
npm run smoke:billing
# equivalent core:
npx vitest run src/tests/billing-checkout.test.ts src/tests/billing-readiness.test.ts
```

Expected: all tests green; smoke prints `PASS` and confirms no live keys.

---

## 5. Enable billing (only after green)

1. Staging: set test keys + `NEXT_PUBLIC_BILLING_ENABLED=true` on preview only.
2. Re-run `npm run smoke:billing` and a full test checkout.
3. Production live keys: separate change-control; never mix with test verification.
4. Annotate release with commit SHA (monitoring runbook § Release annotation).

**Public-launch billing gate:** disabled until this checklist is signed off in test mode.
