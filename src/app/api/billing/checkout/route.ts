import { readSupabaseUser } from "@/lib/auth/request-user";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import {
  BILLING_PLANS,
  isStripeCheckoutSessionConfigured,
} from "@/modules/billing/plans";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMITS,
  rateLimitResponse,
} from "@/lib/server/rate-limit";
import {
  isTrustedMutatingOrigin,
  untrustedOriginResponse,
} from "@/lib/server/request-origin";

function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key);
}

/**
 * Resolves the authenticated user's Supabase UUID for use as
 * `client_reference_id` in the Stripe Checkout Session.
 *
 * WHY THIS ID:
 *   `user.id` is the Supabase auth UUID — the same value stored in
 *   `profiles.id` and referenced by `billing_customers.profile_id`.
 *   Using it here lets the webhook handler auto-link completed purchases
 *   to the correct coach profile row without any additional lookup.
 *   It is a random UUID (no PII) and is never returned to the browser.
 *
 * FALLBACK:
 *   If the session is absent (unauthenticated marketing-page checkout),
 *   `null` is returned and `client_reference_id` is omitted from the
 *   Stripe session. The webhook will log and require manual linking in
 *   that case — acceptable for the founding cohort.
 */
async function resolveProfileId(): Promise<string | null> {
  try {
    const supabase = await createSupabaseServerComponentClient();
    const {
      data: { user },
    } = await readSupabaseUser(supabase);
    return user?.id ?? null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!isTrustedMutatingOrigin(request)) {
    return untrustedOriginResponse();
  }

  const ip = getClientIp(request);
  const limit = checkRateLimit(ip, RATE_LIMITS.checkout);
  if (!limit.allowed) {
    return rateLimitResponse(limit.retryAfterSec);
  }

  let requestedPlan: string | undefined;

  try {
    const body = await request.json();
    requestedPlan = body.plan as string | undefined;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const plan = BILLING_PLANS.find((item) => item.key === requestedPlan);

  if (!plan) {
    return NextResponse.json({ error: "Unknown billing plan." }, { status: 404 });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  if (!isStripeCheckoutSessionConfigured()) {
    return NextResponse.json(
      {
        status: "staged",
        provider: "placeholder",
        plan: { key: plan.key, name: plan.name, priceLabel: plan.priceLabel },
        message:
          "Stripe is not configured. Set STRIPE_SECRET_KEY and STRIPE_PRICE_FOUNDING_COACH_MONTHLY to enable checkout.",
      },
      { status: 503 }
    );
  }

  const stripe = getStripe()!;
  const priceId = process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY!.trim();

  const profileId = await resolveProfileId();

  // Idempotency key: scoped to the profile + plan so that duplicate POST
  // requests from double-clicks or network retries create only one session.
  // Anonymous checkouts (no profileId) get a random key per request — duplicate
  // protection there is the cancel button, which is acceptable for closed beta.
  const idempotencyKey = profileId
    ? `checkout-${profileId}-${plan.key}`
    : undefined;

  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        payment_method_types: ["card"],
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: `${appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/checkout/cancel`,
        // Stable coach profile UUID — lets the webhook auto-link the purchase
        // to billing_customers.profile_id without a manual mapping step.
        ...(profileId !== null ? { client_reference_id: profileId } : {}),
        metadata: {
          planKey: plan.key,
          planName: plan.name,
        },
        subscription_data: {
          metadata: {
            planKey: plan.key,
          },
        },
      },
      idempotencyKey ? { idempotencyKey } : undefined
    );

    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error("[billing/checkout] Stripe error:", err);
    return NextResponse.json(
      { error: "Failed to create checkout session. Please try again." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const requestedPlan = searchParams.get("plan");
  const plan = BILLING_PLANS.find((item) => item.key === requestedPlan);

  if (!plan) {
    return NextResponse.json({ error: "Unknown billing plan." }, { status: 404 });
  }

  return NextResponse.json(
    {
      status: "staged",
      plan: { key: plan.key, name: plan.name, priceLabel: plan.priceLabel },
      message: "Use POST /api/billing/checkout with { plan } to start checkout.",
    },
    { status: 200 }
  );
}
