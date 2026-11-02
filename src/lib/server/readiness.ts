/**
 * Production readiness checks — server-only module.
 *
 * This file MUST NOT be imported from any client component.
 * It reads server-only env vars and may hit the database.
 *
 * Called by:
 *   - GET /api/internal/readiness  (JSON — Bearer gate; closed when the secret is absent)
 *   - /internal/readiness          (Server Component — admin via JWT app_metadata.role in middleware)
 */

import { timingSafeEqual } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasSupabasePublicEnv } from "@/lib/supabase/env";
import { hasSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";

export type CheckStatus = "ok" | "warn" | "fail";

export interface ReadinessCheck {
  id: string;
  label: string;
  status: CheckStatus;
  message: string;
}

export interface ProductionReadiness {
  /** Aggregate status: ok only when every check passes. */
  overall: "ok" | "degraded" | "not_ready";
  checks: ReadinessCheck[];
  checkedAt: string;
}

// ─── Individual checks ────────────────────────────────────────────────────────

function checkStripeSecretKey(): ReadinessCheck {
  const ok = Boolean(process.env.STRIPE_SECRET_KEY);
  return {
    id: "stripe_secret_key",
    label: "Stripe secret key (STRIPE_SECRET_KEY)",
    status: ok ? "ok" : "fail",
    message: ok
      ? "Present — checkout sessions can be created."
      : "Missing — POST /api/billing/checkout returns 503.",
  };
}

function checkStripePriceId(): ReadinessCheck {
  const ok = Boolean(process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY);
  return {
    id: "stripe_price_id",
    label: "Stripe price ID (STRIPE_PRICE_FOUNDING_COACH_MONTHLY)",
    status: ok ? "ok" : "fail",
    message: ok
      ? "Present — founding-coach plan price is wired."
      : "Missing — checkout returns 503 even if secret key is set.",
  };
}

function checkStripeWebhookSecret(): ReadinessCheck {
  const ok = Boolean(process.env.STRIPE_WEBHOOK_SECRET);
  return {
    id: "stripe_webhook_secret",
    label: "Stripe webhook secret (STRIPE_WEBHOOK_SECRET)",
    status: ok ? "ok" : "fail",
    message: ok
      ? "Present — POST /api/webhooks/stripe will verify signatures."
      : "Missing — all webhook deliveries return 400 (signature check fails).",
  };
}

function checkStripePublishableKey(): ReadinessCheck {
  const ok = Boolean(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
  return {
    id: "stripe_publishable_key",
    label: "Stripe publishable key (NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)",
    status: ok ? "ok" : "warn",
    message: ok
      ? "Present — client-side Stripe.js can be initialised."
      : "Missing — CheckoutButton cannot initialise Stripe.js on the client.",
  };
}

function checkAnalyticsEndpoint(): ReadinessCheck {
  const ok = Boolean(process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT?.trim());
  return {
    id: "analytics_endpoint",
    label: "Analytics endpoint (NEXT_PUBLIC_ANALYTICS_ENDPOINT)",
    status: ok ? "ok" : "warn",
    message: ok
      ? "Present — client queue will flush to the configured endpoint."
      : "Not set — events are queued in localStorage only; no historical data persists.",
  };
}

function checkSupabasePublicEnv(): ReadinessCheck {
  const ok = hasSupabasePublicEnv();
  return {
    id: "supabase_public_env",
    label: "Supabase public env (URL + anon key)",
    status: ok ? "ok" : "fail",
    message: ok
      ? "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are set."
      : "NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is missing — auth and DB are broken.",
  };
}

function checkNextPublicAppUrl(): ReadinessCheck {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (!raw) {
    return {
      id: "next_public_app_url",
      label: "App URL (NEXT_PUBLIC_APP_URL)",
      status: "fail",
      message:
        "Missing — invite and password-reset email links default to http://localhost:3000 " +
        "and will be unreachable in production. " +
        "Set NEXT_PUBLIC_APP_URL to the deployed origin, e.g. https://vanta.vercel.app. " +
        "Reference: docs/deployment/ENVIRONMENT.md",
    };
  }

  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return {
      id: "next_public_app_url",
      label: "App URL (NEXT_PUBLIC_APP_URL)",
      status: "fail",
      message:
        `Set to "${raw}" but this is not a valid URL — fix NEXT_PUBLIC_APP_URL ` +
        "to the deployed origin (scheme + host, no trailing slash).",
    };
  }

  // Localhost is the .env.example default; it's a silent misconfiguration if
  // accidentally deployed — all invite/reset email links become unreachable.
  if (u.username || u.password) {
    return {
      id: "next_public_app_url",
      label: "App URL (NEXT_PUBLIC_APP_URL)",
      status: "warn",
      message:
        "Set, but the value contains URL credentials. Those credentials are omitted from this check.",
    };
  }

  if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
    return {
      id: "next_public_app_url",
      label: "App URL (NEXT_PUBLIC_APP_URL)",
      status: "warn",
      message:
        `Set to ${raw} — this is a localhost address. ` +
        "Invite and password-reset email links will not be reachable in production. " +
        "Update NEXT_PUBLIC_APP_URL to the deployed origin.",
    };
  }

  return {
    id: "next_public_app_url",
    label: "App URL (NEXT_PUBLIC_APP_URL)",
    status: "ok",
    message: `Set — invite/reset email links use ${u.protocol}//${u.host}.`,
  };
}

function checkSupabaseServiceRoleEnv(): ReadinessCheck {
  const ok = hasSupabaseServiceRoleEnv();
  return {
    id: "supabase_service_role",
    label: "Supabase service role key (SUPABASE_SERVICE_ROLE_KEY)",
    status: ok ? "ok" : "fail",
    message: ok
      ? "Present — server-side admin operations (analytics ingest, webhooks) are enabled."
      : "Missing — POST /api/events and POST /api/webhooks/stripe Supabase writes will fail.",
  };
}

/**
 * Verifies that both required storage buckets exist and are accessible via
 * the service role key. Does NOT perform a probe upload — for that use
 * `node scripts/verify-storage.mjs` (which includes upload + signed URL +
 * delete). This check is intentionally lightweight so the readiness endpoint
 * can complete in a single HTTP round-trip.
 *
 * Failure here means the video upload flow is broken for all athletes.
 */
async function checkStorageBuckets(): Promise<ReadinessCheck> {
  if (!hasSupabasePublicEnv() || !hasSupabaseServiceRoleEnv()) {
    return {
      id: "storage_buckets",
      label: "Storage buckets (rep-videos, rep-thumbnails)",
      status: "fail",
      message:
        "Skipped — Supabase env vars are missing; cannot reach storage. " +
        "Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.",
    };
  }

  try {
    const admin = getSupabaseAdminClient();
    const { data: buckets, error } = await admin.storage.listBuckets();

    if (error) {
      return {
        id: "storage_buckets",
        label: "Storage buckets (rep-videos, rep-thumbnails)",
        status: "fail",
        message:
          `listBuckets() failed: ${error.message} — ` +
          "SUPABASE_SERVICE_ROLE_KEY may be wrong or the Supabase project is paused. " +
          "Run: node scripts/verify-storage.mjs",
      };
    }

    const bucketIds = new Set((buckets ?? []).map((b) => b.id));
    const required = ["rep-videos", "rep-thumbnails"];
    const missing = required.filter((id) => !bucketIds.has(id));

    if (missing.length > 0) {
      return {
        id: "storage_buckets",
        label: "Storage buckets (rep-videos, rep-thumbnails)",
        status: "fail",
        message:
          `Missing buckets: ${missing.join(", ")} — ` +
          "apply migration 20260406120000_vanta_initial_schema.sql to the correct Supabase project. " +
          "Run: node scripts/verify-storage.mjs",
      };
    }

    return {
      id: "storage_buckets",
      label: "Storage buckets (rep-videos, rep-thumbnails)",
      status: "ok",
      message:
        "rep-videos and rep-thumbnails exist and are reachable via service role. " +
        "Run node scripts/verify-storage.mjs for a full probe-upload verification.",
    };
  } catch (err) {
    return {
      id: "storage_buckets",
      label: "Storage buckets (rep-videos, rep-thumbnails)",
      status: "fail",
      message: "Unexpected error checking storage. The raw error was not included.",
    };
  }
}

/**
 * Verifies that the two core application tables are reachable. A failure here
 * means either the initial schema migration was never applied or Supabase is
 * unreachable — both conditions break sign-up, login, and the athlete upload
 * flow entirely.
 */
async function checkCoreSchema(): Promise<ReadinessCheck> {
  if (!hasSupabasePublicEnv() || !hasSupabaseServiceRoleEnv()) {
    return {
      id: "core_schema",
      label: "Core DB schema (profiles, rep_captures)",
      status: "fail",
      message:
        "Skipped — Supabase env vars are missing; cannot reach the database.",
    };
  }

  try {
    const admin = getSupabaseAdminClient();
    const [profilesResult, repCapturesResult] = await Promise.all([
      admin.from("profiles").select("id", { count: "exact", head: true }),
      admin.from("rep_captures").select("id", { count: "exact", head: true }),
    ]);

    const failures: string[] = [];
    if (profilesResult.error) {
      failures.push(`profiles: ${profilesResult.error.message}`);
    }
    if (repCapturesResult.error) {
      failures.push(`rep_captures: ${repCapturesResult.error.message}`);
    }

    if (failures.length > 0) {
      return {
        id: "core_schema",
        label: "Core DB schema (profiles, rep_captures)",
        status: "fail",
        message:
          `Table query failed — ${failures.join("; ")}. ` +
          "Apply supabase/migrations/20260406120000_vanta_initial_schema.sql " +
          "to the correct Supabase project and verify NEXT_PUBLIC_SUPABASE_URL.",
      };
    }

    return {
      id: "core_schema",
      label: "Core DB schema (profiles, rep_captures)",
      status: "ok",
      message:
        "profiles and rep_captures tables are reachable via service role — " +
        "core schema migration is applied.",
    };
  } catch (err) {
    return {
      id: "core_schema",
      label: "Core DB schema (profiles, rep_captures)",
      status: "fail",
      message: "Unexpected error contacting Supabase. The raw error was not included.",
    };
  }
}

async function checkAnalyticsTable(): Promise<ReadinessCheck> {
  if (!hasSupabasePublicEnv() || !hasSupabaseServiceRoleEnv()) {
    return {
      id: "analytics_table",
      label: "analytics_events table reachable",
      status: "fail",
      message:
        "Skipped — Supabase env vars are missing; cannot reach the database.",
    };
  }

  try {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("analytics_events")
      .select("id", { count: "exact", head: true });

    if (error) {
      return {
        id: "analytics_table",
        label: "analytics_events table reachable",
        status: "fail",
        message: `Table query failed: ${error.message} — run 20260407130000_analytics_events.sql migration.`,
      };
    }

    return {
      id: "analytics_table",
      label: "analytics_events table reachable",
      status: "ok",
      message: "analytics_events table exists and is reachable via service role.",
    };
  } catch (err) {
    return {
      id: "analytics_table",
      label: "analytics_events table reachable",
      status: "fail",
      message: "Unexpected error contacting Supabase. The raw error was not included.",
    };
  }
}

// ─── Aggregate ────────────────────────────────────────────────────────────────

export async function getProductionReadiness(): Promise<ProductionReadiness> {
  const syncChecks: ReadinessCheck[] = [
    checkSupabasePublicEnv(),
    checkSupabaseServiceRoleEnv(),
    checkNextPublicAppUrl(),
    checkStripeSecretKey(),
    checkStripePriceId(),
    checkStripeWebhookSecret(),
    checkStripePublishableKey(),
    checkAnalyticsEndpoint(),
  ];

  // Run async checks in parallel to keep the endpoint fast.
  const [storageBucketsCheck, analyticsTableCheck, coreSchemaCheck] =
    await Promise.all([
      checkStorageBuckets(),
      checkAnalyticsTable(),
      checkCoreSchema(),
    ]);

  const checks = [
    ...syncChecks,
    coreSchemaCheck,
    storageBucketsCheck,
    analyticsTableCheck,
  ];

  const failCount = checks.filter((c) => c.status === "fail").length;
  const overall: ProductionReadiness["overall"] =
    failCount === 0 ? "ok" : failCount <= 3 ? "degraded" : "not_ready";

  return { overall, checks, checkedAt: new Date().toISOString() };
}

// ─── Token gate (server-side only) ───────────────────────────────────────────

/**
 * Returns true only when a configured readiness secret matches the bearer token.
 *
 * A missing, empty, or whitespace-only INTERNAL_READINESS_SECRET denies access.
 * Diagnostic routes must not become public because an operator forgot the secret.
 * The comparison uses timingSafeEqual and does not distinguish a missing secret
 * from a wrong token.
 */
export function isReadinessAuthorised(token: string | null | undefined): boolean {
  const secret = process.env.INTERNAL_READINESS_SECRET;
  if (typeof secret !== "string" || secret.trim() === "") return false;
  if (typeof token !== "string" || token.length === 0) return false;
  const provided = Buffer.from(token);
  const expected = Buffer.from(secret);
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}
