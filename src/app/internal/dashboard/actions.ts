"use server";

/**
 * Internal dashboard — server-side analytics from `analytics_events`.
 * Requires: signed-in admin via JWT `user_metadata.role === "admin"` (same rule as
 * `src/middleware.ts` for `/internal/*`), and `SUPABASE_SERVICE_ROLE_KEY` so the service
 * client can read the table (RLS has no user policies).
 */

import { sessionHasAdminRole } from "@/lib/auth/session-role";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";
import {
  aggregateAnalyticsEvents,
  type AnalyticsAggregates,
} from "@/lib/analytics-aggregates";

const DEFAULT_WINDOW_DAYS = 30;
const MAX_ROWS = 25_000;

export type InternalDbAnalyticsResult =
  | {
      ok: true;
      windowDays: number;
      sinceIso: string;
      fetchedRows: number;
      capped: boolean;
      aggregates: AnalyticsAggregates;
      /**
       * Active Stripe subscriptions recorded by the signature-verified webhook in
       * `billing_customers`. The only paid-conversion figure; null if unreadable.
       */
      verifiedPaidSubscriptions: number | null;
    }
  | {
      ok: false;
      code:
        | "unauthenticated"
        | "forbidden"
        | "service_role_missing"
        | "query_failed";
      message: string;
    };

export async function getInternalDatabaseAnalyticsAction(
  windowDays: number = DEFAULT_WINDOW_DAYS
): Promise<InternalDbAnalyticsResult> {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      code: "unauthenticated",
      message: "Sign in to load database analytics.",
    };
  }

  if (!sessionHasAdminRole(user)) {
    return {
      ok: false,
      code: "forbidden",
      message:
        "Only admin accounts can load internal analytics. Your JWT must include user_metadata.role = \"admin\" (set in Supabase Auth for this user). profiles.role alone is not used for this gate.",
    };
  }

  if (!hasSupabaseServiceRoleEnv()) {
    return {
      ok: false,
      code: "service_role_missing",
      message:
        "SUPABASE_SERVICE_ROLE_KEY is not set. The dashboard cannot read analytics_events from the database.",
    };
  }

  try {
    const admin = getSupabaseAdminClient();
    const since = new Date(
      Date.now() - Math.max(1, Math.min(windowDays, 365)) * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data, error } = await admin
      .from("analytics_events")
      .select("name, props")
      .gte("ts", since)
      .order("ts", { ascending: false })
      .limit(MAX_ROWS);

    if (error) {
      return {
        ok: false,
        code: "query_failed",
        message: `${error.message} — confirm migration 20260407130000_analytics_events.sql is applied.`,
      };
    }

    const { count: paidCount, error: paidError } = await admin
      .from("billing_customers")
      .select("id", { count: "exact", head: true })
      .eq("provider", "stripe")
      .eq("subscription_status", "active")
      .not("external_customer_id", "is", null);

    if (paidError) {
      console.error("[internal/dashboard] billing_customers count failed:", paidError.message);
    }

    const rows = (data ?? []).map((r) => ({
      name: r.name,
      props: (r.props ?? {}) as Record<string, unknown>,
    }));

    return {
      ok: true,
      windowDays: Math.max(1, Math.min(windowDays, 365)),
      sinceIso: since,
      fetchedRows: rows.length,
      capped: rows.length >= MAX_ROWS,
      aggregates: aggregateAnalyticsEvents(rows),
      verifiedPaidSubscriptions: paidError ? null : (paidCount ?? 0),
    };
  } catch (e) {
    return {
      ok: false,
      code: "query_failed",
      message: e instanceof Error ? e.message : "Unexpected error loading analytics.",
    };
  }
}
