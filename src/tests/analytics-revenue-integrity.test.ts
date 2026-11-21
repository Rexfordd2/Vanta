/**
 * Regression: an anonymous, fabricated `checkout_completed` event must never
 * become an authoritative paid conversion.
 *
 * Path under test: POST /api/events → analytics_events rows → internal dashboard
 * action. Paid subscriptions must come only from `billing_customers` (written by
 * the signature-verified Stripe webhook).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  analyticsRows: [] as Array<{ name: string; props: Record<string, unknown> }>,
  billingActiveCount: 0 as number,
  billingFilters: [] as Array<[string, string, unknown?]>,
}));

const { mockFrom } = vi.hoisted(() => {
  const mockFrom = vi.fn((table: string) => {
    if (table === "analytics_events") {
      return {
        insert: vi.fn(async (rows: Array<{ name: string; props: Record<string, unknown> }>) => {
          db.analyticsRows.push(...rows.map((r) => ({ name: r.name, props: r.props })));
          return { error: null };
        }),
        select: vi.fn(() => ({
          gte: () => ({
            order: () => ({
              limit: async () => ({ data: db.analyticsRows, error: null }),
            }),
          }),
        })),
      };
    }
    if (table === "billing_customers") {
      const chain = {
        eq: (col: string, val: unknown) => {
          db.billingFilters.push(["eq", col, val]);
          return chain;
        },
        not: (col: string, op: string, val: unknown) => {
          db.billingFilters.push(["not", col, `${op}:${String(val)}`]);
          return Promise.resolve({ count: db.billingActiveCount, error: null });
        },
      };
      return { select: vi.fn(() => chain) };
    }
    throw new Error(`unexpected table ${table}`);
  });
  return { mockFrom };
});

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: vi.fn(() => ({ from: mockFrom })),
}));

vi.mock("@/lib/supabase/env-server", () => ({
  hasSupabaseServiceRoleEnv: vi.fn(() => true),
}));

vi.mock("@/lib/server/analytics-ingest-rate-limit", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/server/analytics-ingest-rate-limit")
  >("@/lib/server/analytics-ingest-rate-limit");
  return { ...actual, checkAnalyticsIngestRateLimit: vi.fn(() => ({ allowed: true })) };
});

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "admin-1" } }, error: null }),
    },
  })),
}));

vi.mock("@/lib/auth/session-role", () => ({
  sessionHasAdminRole: vi.fn(() => true),
}));

import { POST } from "../app/api/events/route";
import { getInternalDatabaseAnalyticsAction } from "../app/internal/dashboard/actions";
import { aggregateAnalyticsEvents } from "@/lib/analytics-aggregates";
import {
  CLIENT_REPORTED_CHECKOUT_EVENT,
  reclassifyUntrustedClientEvent,
} from "@/lib/analytics-trust";

function post(events: unknown[]) {
  return POST(
    new Request("http://localhost:3000/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events }),
    })
  );
}

const now = () => new Date().toISOString();

const fabricatedCheckout = {
  name: "checkout_completed",
  props: {
    planKey: "founding_coach",
    stripeSessionId: "cs_live_FABRICATEDbyCaller0001",
    verified: true,
    source: "stripe_webhook",
    amount: 9900,
  },
  ts: now(),
  sessionId: "attacker-session",
  eventId: "evt-fabricated-0001",
};

describe("analytics revenue integrity", () => {
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    db.analyticsRows = [];
    db.billingActiveCount = 0;
    db.billingFilters = [];
    errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    errSpy.mockRestore();
  });

  it("stores an anonymous checkout_completed as client-reported and unverified", async () => {
    const res = await post([fabricatedCheckout]);
    expect(res.status).toBe(200);

    expect(db.analyticsRows).toHaveLength(1);
    const row = db.analyticsRows[0]!;
    expect(row.name).toBe(CLIENT_REPORTED_CHECKOUT_EVENT);
    expect(row.name).not.toBe("checkout_completed");
    expect(row.props.verified).toBe(false);
    expect(row.props.reportedName).toBe("checkout_completed");
  });

  it("keeps ordinary anonymous funnel events unchanged", async () => {
    await post([
      { name: "landing_viewed", props: { path: "/" }, ts: now() },
      { name: "beta_cta_clicked", props: { source: "hero" }, ts: now() },
      { name: "checkout_started", props: { planKey: "founding_coach", source: "pricing" }, ts: now() },
    ]);

    expect(db.analyticsRows.map((r) => r.name)).toEqual([
      "landing_viewed",
      "beta_cta_clicked",
      "checkout_started",
    ]);
    expect(db.analyticsRows.every((r) => !("verified" in r.props))).toBe(true);
  });

  it("does not create a paid conversion on the internal dashboard from fabricated events", async () => {
    await post([fabricatedCheckout, { ...fabricatedCheckout, eventId: "evt-fabricated-0002" }]);
    // A historical row stored before reclassification was also browser-supplied.
    db.analyticsRows.push({ name: "checkout_completed", props: { verified: true } });

    const result = await getInternalDatabaseAnalyticsAction(30);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.verifiedPaidSubscriptions).toBe(0);
    expect(result.aggregates.checkoutSuccessViewsUnverified).toBe(3);
    expect(result.aggregates).not.toHaveProperty("checkoutsCompleted");
  });

  it("reads paid subscriptions only from active Stripe rows in billing_customers", async () => {
    db.billingActiveCount = 2;

    const result = await getInternalDatabaseAnalyticsAction(30);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.verifiedPaidSubscriptions).toBe(2);
    expect(result.aggregates.checkoutSuccessViewsUnverified).toBe(0);
    expect(db.billingFilters).toEqual([
      ["eq", "provider", "stripe"],
      ["eq", "subscription_status", "active"],
      ["not", "external_customer_id", "is:null"],
    ]);
  });

  it("never counts client-reported checkout views as anything but unverified", () => {
    const a = aggregateAnalyticsEvents([
      reclassifyUntrustedClientEvent({ name: "checkout_completed", props: { verified: true } }) as {
        name: string;
        props: Record<string, unknown>;
      },
      { name: CLIENT_REPORTED_CHECKOUT_EVENT, props: { verified: true } },
      { name: "checkout_started", props: {} },
    ]);
    expect(a.checkoutSuccessViewsUnverified).toBe(2);
    expect(a.checkoutsStarted).toBe(1);
  });
});
