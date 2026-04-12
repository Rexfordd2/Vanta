import { describe, it, expect, afterEach } from "vitest";
import {
  getBillingReadiness,
  isStripeCheckoutSessionConfigured,
} from "@/modules/billing/plans";

describe("billing readiness", () => {
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  });

  it("isStripeCheckoutSessionConfigured is false when vars missing", () => {
    expect(isStripeCheckoutSessionConfigured()).toBe(false);
  });

  it("isStripeCheckoutSessionConfigured is true when secret + price set", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY = "price_x";
    expect(isStripeCheckoutSessionConfigured()).toBe(true);
  });

  it("getBillingReadiness status ready matches checkout session only", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY = "price_x";
    const r = getBillingReadiness();
    expect(r.status).toBe("ready");
    expect(r.checkoutSessionConfigured).toBe(true);
    expect(r.webhookConfigured).toBe(false);
    expect(r.publishableKeyConfigured).toBe(false);
  });

  it("getBillingReadiness flags webhook and publishable when set", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY = "price_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_x";
    const r = getBillingReadiness();
    expect(r.webhookConfigured).toBe(true);
    expect(r.publishableKeyConfigured).toBe(true);
  });
});
