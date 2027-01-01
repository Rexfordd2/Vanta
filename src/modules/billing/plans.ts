import { FLAGS } from "@/config/feature-flags";

export const FOUNDING_COACH_PLAN_KEY = "founding-coach-beta-monthly";

export interface BillingPlan {
  key: string;
  name: string;
  audience: "coach";
  interval: "month";
  priceLabel: string;
  monthlyPriceUsd: number;
  includedAthleteSeats: number;
  additionalSeatPriceUsd: number | null;
  description: string;
  features: string[];
}

export const BILLING_PLANS: BillingPlan[] = [
  {
    key: FOUNDING_COACH_PLAN_KEY,
    name: "Founding Coach Beta",
    audience: "coach",
    interval: "month",
    priceLabel: "$149/mo",
    monthlyPriceUsd: 149,
    includedAthleteSeats: 25,
    additionalSeatPriceUsd: null,
    description:
      "Coach subscription for programs that want movement-specific rep grading, a review queue with override, and roster-wide correction trends.",
    features: [
      "25 athlete seats under one coach account",
      "Coach review queue with override controls",
      "Vanta Trials assignments and proof-of-improvement views",
      "Priority onboarding during beta",
    ],
  },
];

export interface BillingReadiness {
  enabled: boolean;
  provider: "placeholder" | "stripe";
  /**
   * "ready" when hosted Checkout can be created (matches POST /api/billing/checkout
   * success preconditions). Webhook / publishable key may still be missing.
   */
  status: "disabled" | "staged" | "ready";
  checkoutUrl: string | null;
  /** True when STRIPE_SECRET_KEY + STRIPE_PRICE_FOUNDING_COACH_MONTHLY are non-empty. */
  checkoutSessionConfigured: boolean;
  /** Required for POST /api/webhooks/stripe signature verification. */
  webhookConfigured: boolean;
  /** Needed for Stripe.js on the client; hosted Checkout works without it. */
  publishableKeyConfigured: boolean;
}

/** Non-empty trimmed env — same rules as POST /api/billing/checkout. */
export function isStripeCheckoutSessionConfigured(): boolean {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  const price = process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY?.trim();
  return Boolean(secret && price);
}

export function getFoundingCoachPlan(): BillingPlan {
  return BILLING_PLANS[0];
}

export function getBillingReadiness(): BillingReadiness {
  const checkoutSessionConfigured = isStripeCheckoutSessionConfigured();
  const webhookConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const publishableKeyConfigured = Boolean(
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim()
  );
  const status: BillingReadiness["status"] = checkoutSessionConfigured
    ? "ready"
    : FLAGS.billingEnabled
      ? "staged"
      : "disabled";

  return {
    enabled: FLAGS.billingEnabled || checkoutSessionConfigured,
    provider: checkoutSessionConfigured ? "stripe" : "placeholder",
    status,
    checkoutUrl: null,
    checkoutSessionConfigured,
    webhookConfigured,
    publishableKeyConfigured,
  };
}

/**
 * How the price may be described in public. Until checkout can actually be
 * created, the price is a plan, not something on sale.
 */
export function getPublicPriceCopy(
  plan: BillingPlan,
  readiness: BillingReadiness
): { price: string; note: string } {
  if (readiness.status === "ready") {
    return {
      price: plan.priceLabel,
      note: "Billed monthly through Stripe. You see the full terms before you pay.",
    };
  }
  return {
    price: `${plan.priceLabel} planned`,
    note: "Checkout is not open yet. Requesting beta access is free and does not start a charge.",
  };
}

export interface CoachBillingSnapshot {
  planKey: string;
  includedAthleteSeats: number;
  activeAthleteSeats: number;
  availableAthleteSeats: number;
  subscriptionStatus: "inactive" | "beta" | "active";
}

export function getDefaultCoachBillingSnapshot(): CoachBillingSnapshot {
  const plan = getFoundingCoachPlan();

  return {
    planKey: plan.key,
    includedAthleteSeats: plan.includedAthleteSeats,
    activeAthleteSeats: 0,
    availableAthleteSeats: plan.includedAthleteSeats,
    subscriptionStatus: "beta",
  };
}
