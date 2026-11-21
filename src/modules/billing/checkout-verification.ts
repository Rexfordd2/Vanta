import "server-only";
import Stripe from "stripe";
import {
  BILLING_PLANS,
  isStripeCheckoutSessionConfigured,
} from "@/modules/billing/plans";

/**
 * Server-side confirmation for `/checkout/success`.
 *
 * The `session_id` query parameter is attacker-controlled: anyone can open the
 * success URL with any value. The page may only describe a subscription as
 * started after Stripe itself reports a completed, paid subscription checkout
 * for one of our plans.
 */
export type CheckoutConfirmation =
  | { state: "confirmed"; sessionId: string; planKey: string; planName: string }
  | { state: "processing" }
  | { state: "unconfirmed" };

const CHECKOUT_SESSION_ID_PATTERN = /^cs_(test|live)_[A-Za-z0-9]{8,240}$/;

export function isPlausibleCheckoutSessionId(value: unknown): value is string {
  return typeof value === "string" && CHECKOUT_SESSION_ID_PATTERN.test(value);
}

type RetrieveSession = (sessionId: string) => Promise<Stripe.Checkout.Session>;

function defaultRetrieve(): RetrieveSession | null {
  if (!isStripeCheckoutSessionConfigured()) return null;
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!.trim());
  return (sessionId) => stripe.checkout.sessions.retrieve(sessionId);
}

export async function confirmCheckoutSession(
  rawSessionId: unknown,
  retrieve: RetrieveSession | null = defaultRetrieve()
): Promise<CheckoutConfirmation> {
  if (!retrieve || !isPlausibleCheckoutSessionId(rawSessionId)) {
    return { state: "unconfirmed" };
  }

  let session: Stripe.Checkout.Session;
  try {
    session = await retrieve(rawSessionId);
  } catch (err) {
    console.warn(
      "[checkout/success] Stripe session lookup failed:",
      err instanceof Error ? err.message : "unknown error"
    );
    return { state: "unconfirmed" };
  }

  const plan = BILLING_PLANS.find((item) => item.key === session.metadata?.planKey);
  if (!plan || session.mode !== "subscription" || session.id !== rawSessionId) {
    return { state: "unconfirmed" };
  }

  if (session.status !== "complete") {
    return { state: "unconfirmed" };
  }

  if (session.payment_status === "paid" || session.payment_status === "no_payment_required") {
    return {
      state: "confirmed",
      sessionId: session.id,
      planKey: plan.key,
      planName: plan.name,
    };
  }

  // Completed checkout whose payment method settles asynchronously.
  return { state: "processing" };
}
