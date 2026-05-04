/**
 * Operator-facing deployment snapshot (no secret values).
 * Consumed by GET /api/launch/status.
 *
 * `deployment` reflects build-time NEXT_PUBLIC_* values on the running bundle
 * (Vercel inlines them at build). Use preflight to compare against your shell
 * and LAUNCH_BASE_URL.
 */

import { resolveDeploymentAppVersion } from "@/lib/server/deployment-version";
import { getBillingReadiness } from "@/modules/billing/plans";

function isAnalyticsFlushConfigured(): boolean {
  const v = process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT;
  return Boolean(v && v.trim().length > 0);
}

/** Hostname only, e.g. `abcdefgh.supabase.co`, or null if unset/unparseable. */
export function supabaseProjectHostFromEnv(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).host;
  } catch {
    return null;
  }
}

/** Normalized origin (scheme + host), no path — matches how operators should set LAUNCH_BASE_URL. */
export function configuredAppOriginFromEnv(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

/**
 * Raw demo-mode knob as baked into the deployment (build-time public env).
 * Closed-beta preflight requires `"false"` explicitly — see SHIP_CHECKLIST §2.4.
 */
export function demoModeSettingFromEnv(): "true" | "false" | "unset" {
  const v = process.env.NEXT_PUBLIC_DEMO_MODE?.trim();
  if (v === "true" || v === "1") return "true";
  if (v === "false" || v === "0") return "false";
  return "unset";
}

export interface LaunchStatusPayload {
  deployment: {
    /** True when this build has demo auth bypass — must never be true for real closed beta. */
    demoMode: boolean;
    /**
     * Same source as `demoMode` but tri-state for operators: unset means the
     * host did not set `NEXT_PUBLIC_DEMO_MODE=false` explicitly.
     */
    demoModeSetting: "true" | "false" | "unset";
    supabaseProjectHost: string | null;
    /** True when anon key is non-empty (never the key itself). */
    supabaseAnonKeyConfigured: boolean;
    configuredAppOrigin: string | null;
    /** Resolved build/deploy identity — see `resolveDeploymentAppVersion`. */
    appVersion: string;
  };
  billing: {
    status: "disabled" | "staged" | "ready";
    provider: "placeholder" | "stripe";
    checkoutSessionConfigured: boolean;
    webhookConfigured: boolean;
    publishableKeyConfigured: boolean;
  };
  analytics: {
    clientFlushEndpointConfigured: boolean;
  };
  checkedAt: string;
}

export function getLaunchStatusPayload(): LaunchStatusPayload {
  const b = getBillingReadiness();
  return {
    deployment: {
      demoMode: process.env.NEXT_PUBLIC_DEMO_MODE === "true",
      demoModeSetting: demoModeSettingFromEnv(),
      supabaseProjectHost: supabaseProjectHostFromEnv(),
      supabaseAnonKeyConfigured: Boolean(
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
      ),
      configuredAppOrigin: configuredAppOriginFromEnv(),
      appVersion: resolveDeploymentAppVersion(),
    },
    billing: {
      status: b.status,
      provider: b.provider,
      checkoutSessionConfigured: b.checkoutSessionConfigured,
      webhookConfigured: b.webhookConfigured,
      publishableKeyConfigured: b.publishableKeyConfigured,
    },
    analytics: {
      clientFlushEndpointConfigured: isAnalyticsFlushConfigured(),
    },
    checkedAt: new Date().toISOString(),
  };
}
