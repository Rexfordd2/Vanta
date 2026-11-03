/**
 * Billing — checkout creation and webhook completion tests.
 *
 * Verifies two critical properties of the billing linking flow:
 *
 *   A. Checkout session creation
 *      - Authenticated coach → Stripe receives client_reference_id = user.id
 *      - Unauthenticated visitor → client_reference_id is omitted (key absent)
 *      - Session resolution failure → graceful fallback, checkout still created
 *      - Unknown plan → 404 before Stripe is called
 *      - Stripe not configured → 503 staged response
 *      - Invalid JSON body → 400
 *
 *   B. Webhook — checkout.session.completed
 *      - With client_reference_id → billing_customers upserted with correct profile_id
 *      - Without client_reference_id → upsert NOT called; info logged for manual link
 *      - No customer on session → upsert NOT called
 *      - Invalid signature → 400, no DB call
 *      - Missing stripe-signature header → 400, no DB call
 *
 *   C. Webhook — subscription lifecycle
 *      - customer.subscription.deleted → subscription_status = "inactive"
 *      - customer.subscription.updated (active) → subscription_status = "active"
 *      - customer.subscription.updated (past_due) → subscription_status = "inactive"
 *
 * ID USED FOR client_reference_id:
 *   The Supabase auth user UUID (`user.id`). This equals `profiles.id` and is
 *   referenced directly by `billing_customers.profile_id`. It is a random UUID
 *   (no PII) resolved server-side only — never returned to the browser.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Hoisted mock functions ───────────────────────────────────────────────────
// vi.hoisted runs before vi.mock factories, making these safe to reference
// inside factory closures without triggering a temporal dead zone error.

const {
  mockCreateSession,
  mockConstructEvent,
  mockGetUser,
  mockUpsert,
  mockUpdate,
  mockEq,
  mockFrom,
  mockProfileMaybeSingle,
  mockGetUserById,
  mockEnsureDefaultCoachTeam,
} = vi.hoisted(() => {
  const mockEq = vi.fn().mockResolvedValue({ error: null });
  const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
  const mockUpsert = vi.fn().mockResolvedValue({ error: null });
  const mockProfileMaybeSingle = vi.fn().mockResolvedValue({
    data: { role: "athlete" as const, full_name: null },
    error: null,
  });
  const mockFrom = vi.fn();
  const mockGetUserById = vi.fn();
  const mockEnsureDefaultCoachTeam = vi.fn().mockResolvedValue(undefined);

  return {
    mockCreateSession: vi.fn(),
    mockConstructEvent: vi.fn(),
    mockGetUser: vi.fn(),
    mockUpsert,
    mockUpdate,
    mockEq,
    mockFrom,
    mockProfileMaybeSingle,
    mockGetUserById,
    mockEnsureDefaultCoachTeam,
  };
});

function setupSupabaseAdminFromMock() {
  mockProfileMaybeSingle.mockResolvedValue({
    data: { role: "coach", full_name: "Forged Coach" },
    error: null,
  });
  mockGetUserById.mockResolvedValue({
    data: {
      user: {
        id: "coach-profile-uuid-1234",
        app_metadata: { role: "athlete" },
        user_metadata: { role: "admin" },
      },
    },
    error: null,
  });
  mockEnsureDefaultCoachTeam.mockResolvedValue(undefined);
  mockFrom.mockImplementation((table: string) => {
    if (table === "profiles") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: mockProfileMaybeSingle,
          })),
        })),
      };
    }
    return { upsert: mockUpsert, update: mockUpdate };
  });
}

// ─── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("stripe", () => ({
  default: vi.fn().mockImplementation(() => ({
    checkout: { sessions: { create: mockCreateSession } },
    webhooks: { constructEvent: mockConstructEvent },
  })),
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn().mockResolvedValue({
    auth: { getUser: mockGetUser },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: vi.fn().mockReturnValue({
    from: mockFrom,
    auth: { admin: { getUserById: mockGetUserById } },
  }),
}));

vi.mock("@/lib/auth/coach-team-bootstrap", () => ({
  ensureDefaultCoachTeam: mockEnsureDefaultCoachTeam,
}));

// ─── Route imports (after mocks) ──────────────────────────────────────────────

import { POST as checkoutPOST } from "../app/api/billing/checkout/route";
import { POST as webhookPOST } from "../app/api/webhooks/stripe/route";

// ─── Test fixtures ────────────────────────────────────────────────────────────

const PLAN_KEY = "founding-coach-beta-monthly";
const PROFILE_UUID = "coach-profile-uuid-1234";
const STRIPE_CUSTOMER_ID = "cus_test123";
const STRIPE_SUBSCRIPTION_ID = "sub_test456";

function makeCheckoutRequest(plan: string) {
  return new Request("http://localhost:3000/api/billing/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan }),
  });
}

function makeWebhookRequest(body: string, signature = "valid-sig") {
  return new Request("http://localhost:3000/api/webhooks/stripe", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body,
  });
}

// ─── A. Checkout session creation ─────────────────────────────────────────────

describe("POST /api/billing/checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Re-apply default resolutions that clearAllMocks wipes.
    mockEq.mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockUpsert.mockResolvedValue({ error: null });
    setupSupabaseAdminFromMock();

    process.env.STRIPE_SECRET_KEY = "sk_test_abc";
    process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY = "price_test_xyz";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
  });

  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY;
  });

  it("includes client_reference_id when coach is authenticated", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: PROFILE_UUID } } });
    mockCreateSession.mockResolvedValueOnce({ url: "https://checkout.stripe.com/session" });

    const res = await checkoutPOST(makeCheckoutRequest(PLAN_KEY));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.url).toBe("https://checkout.stripe.com/session");

    expect(mockCreateSession).toHaveBeenCalledOnce();
    // mock.calls[0] is the arg list for the first call; [0][0] is the first positional arg.
    const sessionParams = mockCreateSession.mock.calls[0][0] as Record<string, unknown>;
    expect(sessionParams.client_reference_id).toBe(PROFILE_UUID);
  });

  it("omits client_reference_id key when user is not authenticated", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    mockCreateSession.mockResolvedValueOnce({ url: "https://checkout.stripe.com/session" });

    const res = await checkoutPOST(makeCheckoutRequest(PLAN_KEY));
    expect(res.status).toBe(200);

    const sessionParams = mockCreateSession.mock.calls[0][0] as Record<string, unknown>;
    // The key must be absent — not null/undefined — so Stripe never receives it.
    expect(Object.prototype.hasOwnProperty.call(sessionParams, "client_reference_id")).toBe(false);
  });

  it("omits client_reference_id gracefully when session resolution throws", async () => {
    mockGetUser.mockRejectedValueOnce(new Error("cookie store unavailable"));
    mockCreateSession.mockResolvedValueOnce({ url: "https://checkout.stripe.com/session" });

    const res = await checkoutPOST(makeCheckoutRequest(PLAN_KEY));
    expect(res.status).toBe(200);

    const sessionParams = mockCreateSession.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(sessionParams, "client_reference_id")).toBe(false);
  });

  it("includes metadata.planKey on the Stripe session", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: PROFILE_UUID } } });
    mockCreateSession.mockResolvedValueOnce({ url: "https://s" });

    await checkoutPOST(makeCheckoutRequest(PLAN_KEY));

    const sessionParams = mockCreateSession.mock.calls[0][0] as Record<string, Record<string, string>>;
    expect(sessionParams.metadata.planKey).toBe(PLAN_KEY);
  });

  it("returns 404 for an unknown plan key without calling Stripe", async () => {
    const res = await checkoutPOST(makeCheckoutRequest("not-a-real-plan"));
    expect(res.status).toBe(404);
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it("returns 503 staged response when Stripe env vars are absent", async () => {
    delete process.env.STRIPE_SECRET_KEY;

    const res = await checkoutPOST(makeCheckoutRequest(PLAN_KEY));
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.status).toBe("staged");
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed JSON body", async () => {
    const req = new Request("http://localhost:3000/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json",
    });
    const res = await checkoutPOST(req);
    expect(res.status).toBe(400);
    expect(mockCreateSession).not.toHaveBeenCalled();
  });
});

// ─── B. Webhook — checkout.session.completed ──────────────────────────────────

describe("POST /api/webhooks/stripe — checkout.session.completed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEq.mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockUpsert.mockResolvedValue({ error: null });
    setupSupabaseAdminFromMock();

    process.env.STRIPE_SECRET_KEY = "sk_test_abc";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  });

  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it("upserts billing_customers with profile_id when client_reference_id is set", async () => {
    const stripeEvent = {
      type: "checkout.session.completed",
      data: {
        object: {
          customer: STRIPE_CUSTOMER_ID,
          subscription: STRIPE_SUBSCRIPTION_ID,
          metadata: { planKey: PLAN_KEY },
          customer_email: "coach@example.com",
          customer_details: null,
          client_reference_id: PROFILE_UUID,
        },
      },
    };

    mockConstructEvent.mockReturnValueOnce(stripeEvent);

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);

    expect(mockUpsert).toHaveBeenCalledOnce();
    const upsertArg = mockUpsert.mock.calls[0][0] as Record<string, unknown>;

    expect(upsertArg.profile_id).toBe(PROFILE_UUID);
    expect(upsertArg.external_customer_id).toBe(STRIPE_CUSTOMER_ID);
    expect(upsertArg.subscription_status).toBe("active");
    expect(upsertArg.provider).toBe("stripe");
    expect(upsertArg.plan_key).toBe(PLAN_KEY);
    expect(upsertArg.billing_email).toBe("coach@example.com");
    expect(
      (upsertArg.metadata as Record<string, string>).stripeSubscriptionId
    ).toBe(STRIPE_SUBSCRIPTION_ID);
    expect(mockEnsureDefaultCoachTeam).not.toHaveBeenCalled();
  });

  it("replays the same checkout event through one profile upsert target", async () => {
    const stripeEvent = {
      type: "checkout.session.completed",
      data: {
        object: {
          customer: STRIPE_CUSTOMER_ID,
          subscription: STRIPE_SUBSCRIPTION_ID,
          metadata: { planKey: PLAN_KEY },
          customer_email: "coach@example.com",
          customer_details: null,
          client_reference_id: PROFILE_UUID,
        },
      },
    };
    mockConstructEvent.mockReturnValue(stripeEvent);

    const first = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    const second = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(mockUpsert).toHaveBeenCalledTimes(2);
    expect(mockUpsert.mock.calls[0]?.[1]).toEqual({ onConflict: "profile_id" });
    expect(mockUpsert.mock.calls[1]?.[1]).toEqual({ onConflict: "profile_id" });
    expect(mockEnsureDefaultCoachTeam).not.toHaveBeenCalled();
  });

  it("does not bootstrap a coach team from profiles.role or user_metadata.role", async () => {
    const stripeEvent = {
      type: "checkout.session.completed",
      data: {
        object: {
          customer: STRIPE_CUSTOMER_ID,
          subscription: STRIPE_SUBSCRIPTION_ID,
          metadata: { planKey: PLAN_KEY },
          customer_email: "athlete@example.com",
          customer_details: null,
          client_reference_id: PROFILE_UUID,
        },
      },
    };
    mockConstructEvent.mockReturnValueOnce(stripeEvent);
    mockGetUserById.mockResolvedValueOnce({
      data: {
        user: {
          id: PROFILE_UUID,
          app_metadata: {},
          user_metadata: { role: "coach" },
        },
      },
      error: null,
    });

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);
    expect(mockEnsureDefaultCoachTeam).not.toHaveBeenCalled();
  });

  it("bootstraps a coach team only from trusted app_metadata.role", async () => {
    const stripeEvent = {
      type: "checkout.session.completed",
      data: {
        object: {
          customer: STRIPE_CUSTOMER_ID,
          subscription: STRIPE_SUBSCRIPTION_ID,
          metadata: { planKey: PLAN_KEY },
          customer_email: "coach@example.com",
          customer_details: null,
          client_reference_id: PROFILE_UUID,
        },
      },
    };
    mockConstructEvent.mockReturnValueOnce(stripeEvent);
    mockGetUserById.mockResolvedValueOnce({
      data: {
        user: {
          id: PROFILE_UUID,
          app_metadata: { role: "coach" },
          user_metadata: { role: "athlete" },
        },
      },
      error: null,
    });
    mockProfileMaybeSingle.mockResolvedValueOnce({
      data: { full_name: "Trusted Coach" },
      error: null,
    });

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);
    expect(mockEnsureDefaultCoachTeam).toHaveBeenCalledWith(
      expect.anything(),
      PROFILE_UUID,
      "Trusted Coach's team"
    );
  });

  it("fails closed when trusted role lookup fails", async () => {
    const stripeEvent = {
      type: "checkout.session.completed",
      data: {
        object: {
          customer: STRIPE_CUSTOMER_ID,
          subscription: STRIPE_SUBSCRIPTION_ID,
          metadata: { planKey: PLAN_KEY },
          customer_email: "coach@example.com",
          customer_details: null,
          client_reference_id: PROFILE_UUID,
        },
      },
    };
    mockConstructEvent.mockReturnValueOnce(stripeEvent);
    mockGetUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "not found" },
    });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(500);
    expect(mockEnsureDefaultCoachTeam).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("skips upsert and logs when client_reference_id is absent", async () => {
    const stripeEvent = {
      type: "checkout.session.completed",
      data: {
        object: {
          customer: STRIPE_CUSTOMER_ID,
          subscription: null,
          metadata: {},
          customer_email: "anon@example.com",
          customer_details: null,
          client_reference_id: null,
        },
      },
    };

    mockConstructEvent.mockReturnValueOnce(stripeEvent);
    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining("no client_reference_id"));

    consoleSpy.mockRestore();
  });

  it("skips upsert when no Stripe customer is on the session", async () => {
    const stripeEvent = {
      type: "checkout.session.completed",
      data: {
        object: {
          customer: null,
          subscription: null,
          metadata: {},
          customer_email: null,
          customer_details: null,
          client_reference_id: PROFILE_UUID,
        },
      },
    };

    mockConstructEvent.mockReturnValueOnce(stripeEvent);

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("returns 400 when Stripe signature verification fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockConstructEvent.mockImplementationOnce(() => {
      throw new Error("Signature mismatch");
    });

    const res = await webhookPOST(makeWebhookRequest("{}", "bad-sig"));
    expect(res.status).toBe(400);
    expect(mockUpsert).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("returns 400 when stripe-signature header is missing", async () => {
    const req = new Request("http://localhost:3000/api/webhooks/stripe", {
      method: "POST",
      body: "{}",
    });
    const res = await webhookPOST(req);
    expect(res.status).toBe(400);
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});

// ─── C. Webhook — subscription lifecycle ──────────────────────────────────────

describe("POST /api/webhooks/stripe — subscription lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEq.mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockUpsert.mockResolvedValue({ error: null });
    setupSupabaseAdminFromMock();

    process.env.STRIPE_SECRET_KEY = "sk_test_abc";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  });

  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it("sets subscription_status to inactive on customer.subscription.deleted", async () => {
    const stripeEvent = {
      type: "customer.subscription.deleted",
      data: { object: { customer: STRIPE_CUSTOMER_ID, status: "canceled" } },
    };
    mockConstructEvent.mockReturnValueOnce(stripeEvent);

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);

    expect(mockUpdate).toHaveBeenCalledWith({ subscription_status: "inactive" });
    expect(mockEq).toHaveBeenCalledWith("external_customer_id", STRIPE_CUSTOMER_ID);
  });

  it("sets subscription_status to active on customer.subscription.updated with active status", async () => {
    const stripeEvent = {
      type: "customer.subscription.updated",
      data: { object: { customer: STRIPE_CUSTOMER_ID, status: "active" } },
    };
    mockConstructEvent.mockReturnValueOnce(stripeEvent);

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);

    expect(mockUpdate).toHaveBeenCalledWith({ subscription_status: "active" });
    expect(mockEq).toHaveBeenCalledWith("external_customer_id", STRIPE_CUSTOMER_ID);
  });

  it("sets subscription_status to inactive on customer.subscription.updated with past_due", async () => {
    const stripeEvent = {
      type: "customer.subscription.updated",
      data: { object: { customer: STRIPE_CUSTOMER_ID, status: "past_due" } },
    };
    mockConstructEvent.mockReturnValueOnce(stripeEvent);

    const res = await webhookPOST(makeWebhookRequest(JSON.stringify(stripeEvent)));
    expect(res.status).toBe(200);

    expect(mockUpdate).toHaveBeenCalledWith({ subscription_status: "inactive" });
  });
});
