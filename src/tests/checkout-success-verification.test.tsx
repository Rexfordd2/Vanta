import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type Stripe from "stripe";

const { mockRetrieve } = vi.hoisted(() => ({ mockRetrieve: vi.fn() }));

vi.mock("stripe", () => ({
  default: vi.fn().mockImplementation(() => ({
    checkout: { sessions: { retrieve: mockRetrieve } },
  })),
}));

vi.mock("@/components/marketing/funnel-analytics", () => ({
  CheckoutCompletedBeacon: ({ planKey }: { planKey: string }) => (
    <span data-testid="checkout-completed-beacon">{planKey}</span>
  ),
}));

import {
  confirmCheckoutSession,
  isPlausibleCheckoutSessionId,
} from "@/modules/billing/checkout-verification";
import { FOUNDING_COACH_PLAN_KEY } from "@/modules/billing/plans";
import CheckoutSuccessPage from "@/app/(marketing)/checkout/success/page";

const SESSION_ID = "cs_test_a1B2c3D4e5F6g7H8";

function session(overrides: Partial<Stripe.Checkout.Session> = {}): Stripe.Checkout.Session {
  return {
    id: SESSION_ID,
    mode: "subscription",
    status: "complete",
    payment_status: "paid",
    metadata: { planKey: FOUNDING_COACH_PLAN_KEY },
    ...overrides,
  } as Stripe.Checkout.Session;
}

async function renderPage(sessionId?: string | string[]) {
  const element = await CheckoutSuccessPage({
    searchParams: Promise.resolve(sessionId === undefined ? {} : { session_id: sessionId }),
  });
  return renderToStaticMarkup(element);
}

const UNVERIFIED_CLAIMS = [
  /subscription (is active|has started)/i,
  /payment (succeeded|confirmed)/i,
  /receipt/i,
  /seats? (are|is) ready/i,
  /onboarding details are on their way/i,
];

describe("isPlausibleCheckoutSessionId", () => {
  it("accepts Stripe checkout session ids only", () => {
    expect(isPlausibleCheckoutSessionId(SESSION_ID)).toBe(true);
    expect(isPlausibleCheckoutSessionId("cs_live_ABCDEFGH12345678")).toBe(true);
    expect(isPlausibleCheckoutSessionId("cs_test_x")).toBe(false);
    expect(isPlausibleCheckoutSessionId("pi_test_ABCDEFGH12345678")).toBe(false);
    expect(isPlausibleCheckoutSessionId("cs_test_abc/../../v1/customers")).toBe(false);
    expect(isPlausibleCheckoutSessionId(["cs_test_ABCDEFGH12345678"])).toBe(false);
    expect(isPlausibleCheckoutSessionId(undefined)).toBe(false);
  });
});

describe("confirmCheckoutSession", () => {
  it("is unconfirmed when Stripe is not configured", async () => {
    await expect(confirmCheckoutSession(SESSION_ID, null)).resolves.toEqual({
      state: "unconfirmed",
    });
  });

  it("does not call Stripe for a malformed session id", async () => {
    const retrieve = vi.fn();
    await expect(confirmCheckoutSession("forged", retrieve)).resolves.toEqual({
      state: "unconfirmed",
    });
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("is unconfirmed when Stripe cannot find the session", async () => {
    const retrieve = vi.fn().mockRejectedValue(new Error("No such checkout.session"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(confirmCheckoutSession(SESSION_ID, retrieve)).resolves.toEqual({
      state: "unconfirmed",
    });
    warn.mockRestore();
  });

  it.each([
    ["open checkout", { status: "open" as const, payment_status: "unpaid" as const }],
    ["expired checkout", { status: "expired" as const, payment_status: "unpaid" as const }],
    ["one-time payment mode", { mode: "payment" as const }],
    ["unknown plan", { metadata: { planKey: "something-else" } }],
    ["missing plan metadata", { metadata: null }],
    ["mismatched session id", { id: "cs_test_DifferentSession99" }],
  ])("is unconfirmed for an %s", async (_label, overrides) => {
    const retrieve = vi.fn().mockResolvedValue(session(overrides));
    await expect(confirmCheckoutSession(SESSION_ID, retrieve)).resolves.toEqual({
      state: "unconfirmed",
    });
  });

  it("is processing when the checkout completed but payment has not settled", async () => {
    const retrieve = vi.fn().mockResolvedValue(session({ payment_status: "unpaid" }));
    await expect(confirmCheckoutSession(SESSION_ID, retrieve)).resolves.toEqual({
      state: "processing",
    });
  });

  it("is confirmed for a complete, paid subscription checkout of a known plan", async () => {
    const retrieve = vi.fn().mockResolvedValue(session());
    await expect(confirmCheckoutSession(SESSION_ID, retrieve)).resolves.toEqual({
      state: "confirmed",
      sessionId: SESSION_ID,
      planKey: FOUNDING_COACH_PLAN_KEY,
      planName: "Founding Coach Beta",
    });
    expect(retrieve).toHaveBeenCalledWith(SESSION_ID);
  });
});

describe("/checkout/success page", () => {
  const saved = {
    secret: process.env.STRIPE_SECRET_KEY,
    price: process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY,
  };

  beforeEach(() => {
    mockRetrieve.mockReset();
  });

  afterEach(() => {
    process.env.STRIPE_SECRET_KEY = saved.secret;
    process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY = saved.price;
    if (saved.secret === undefined) delete process.env.STRIPE_SECRET_KEY;
    if (saved.price === undefined) delete process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY;
  });

  describe("without Stripe configuration", () => {
    beforeEach(() => {
      delete process.env.STRIPE_SECRET_KEY;
      delete process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY;
    });

    it.each([
      ["no session id", undefined],
      ["a forged session id", "cs_test_forged1234567890"],
    ])("makes no billing claims and records no conversion for %s", async (_label, id) => {
      const html = await renderPage(id);
      expect(html).toContain('data-checkout-state="unconfirmed"');
      expect(html).toContain("We can’t confirm a checkout from this link.");
      for (const claim of UNVERIFIED_CLAIMS) expect(html).not.toMatch(claim);
      expect(html).not.toContain("checkout-completed-beacon");
      expect(mockRetrieve).not.toHaveBeenCalled();
    });
  });

  describe("with Stripe configured", () => {
    beforeEach(() => {
      process.env.STRIPE_SECRET_KEY = "sk_test_unit_only";
      process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY = "price_unit_only";
    });

    it("stays unconfirmed when Stripe rejects the session id", async () => {
      mockRetrieve.mockRejectedValue(new Error("No such checkout.session"));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const html = await renderPage("cs_test_forged1234567890");
      warn.mockRestore();
      expect(html).toContain('data-checkout-state="unconfirmed"');
      expect(html).not.toContain("checkout-completed-beacon");
    });

    it("shows a processing state without recording a conversion", async () => {
      mockRetrieve.mockResolvedValue(session({ payment_status: "unpaid" }));
      const html = await renderPage(SESSION_ID);
      expect(html).toContain('data-checkout-state="processing"');
      for (const claim of UNVERIFIED_CLAIMS) expect(html).not.toMatch(claim);
      expect(html).not.toContain("checkout-completed-beacon");
    });

    it("confirms and records the conversion only for a verified paid checkout", async () => {
      mockRetrieve.mockResolvedValue(session());
      const html = await renderPage(SESSION_ID);
      expect(html).toContain('data-checkout-state="confirmed"');
      expect(html).toContain("Your Founding Coach Beta subscription has started.");
      expect(html).toContain("checkout-completed-beacon");
      expect(html).not.toMatch(/receipt/i);
      expect(html).not.toMatch(/seats? (are|is) ready/i);
      expect(mockRetrieve).toHaveBeenCalledWith(SESSION_ID);
    });
  });
});
