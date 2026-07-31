import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  checkRateLimit,
  type RateLimitBucketConfig,
  type RateLimitResult,
} from "@/lib/server/rate-limit";
import { hashRateLimitIdentity } from "@/lib/auth/invitation-token";

type AdminClient = SupabaseClient<Database>;

/**
 * Durable fixed-window rate limit backed by `auth_abuse_limits`.
 * Falls back to in-memory limiting only when the shared store is unavailable
 * (misconfiguration / migration not applied) — callers should treat that as
 * degraded, not open.
 */
export async function checkDurableRateLimit(
  key: string,
  config: RateLimitBucketConfig,
  adminClient?: AdminClient
): Promise<RateLimitResult> {
  const hashedKey = hashRateLimitIdentity(key);
  const now = Date.now();

  try {
    const admin = adminClient ?? getSupabaseAdminClient();
    const { data: existing, error: readError } = await admin
      .from("auth_abuse_limits")
      .select("bucket, rate_key, window_start, hit_count")
      .eq("bucket", config.name)
      .eq("rate_key", hashedKey)
      .maybeSingle();

    if (readError) {
      console.error(
        "[durable-rate-limit] read failed; falling back to memory:",
        readError.message
      );
      return checkRateLimit(`${config.name}:${hashedKey}`, config);
    }

    const windowStartMs = existing
      ? new Date(existing.window_start).getTime()
      : NaN;
    const windowExpired =
      !existing ||
      Number.isNaN(windowStartMs) ||
      now - windowStartMs >= config.windowMs;

    if (windowExpired) {
      const { error: upsertError } = await admin.from("auth_abuse_limits").upsert(
        {
          bucket: config.name,
          rate_key: hashedKey,
          window_start: new Date(now).toISOString(),
          hit_count: 1,
          updated_at: new Date(now).toISOString(),
        },
        { onConflict: "bucket,rate_key" }
      );
      if (upsertError) {
        console.error(
          "[durable-rate-limit] upsert failed; falling back to memory:",
          upsertError.message
        );
        return checkRateLimit(`${config.name}:${hashedKey}`, config);
      }
      return { allowed: true };
    }

    if (existing.hit_count >= config.maxRequests) {
      const retryAfterMs = config.windowMs - (now - windowStartMs);
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }

    const nextCount = existing.hit_count + 1;
    const { data: updated, error: updateError } = await admin
      .from("auth_abuse_limits")
      .update({
        hit_count: nextCount,
        updated_at: new Date(now).toISOString(),
      })
      .eq("bucket", config.name)
      .eq("rate_key", hashedKey)
      .eq("hit_count", existing.hit_count)
      .select("hit_count")
      .maybeSingle();

    if (updateError || !updated) {
      // Lost the CAS race — re-check once.
      const { data: raced } = await admin
        .from("auth_abuse_limits")
        .select("hit_count, window_start")
        .eq("bucket", config.name)
        .eq("rate_key", hashedKey)
        .maybeSingle();
      if (raced && raced.hit_count >= config.maxRequests) {
        const racedStart = new Date(raced.window_start).getTime();
        const retryAfterMs = config.windowMs - (now - racedStart);
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        };
      }
      // Soft-allow on transient race; next request will count.
      return { allowed: true };
    }

    return { allowed: true };
  } catch (error) {
    console.error(
      "[durable-rate-limit] unexpected failure; falling back to memory:",
      error instanceof Error ? error.message : "unknown"
    );
    return checkRateLimit(`${config.name}:${hashedKey}`, config);
  }
}

/** Auth/invite abuse buckets — tighter than general in-memory defaults. */
export const DURABLE_AUTH_LIMITS = {
  inviteCreate: { name: "invite-create", windowMs: 60_000, maxRequests: 10 },
  inviteResend: { name: "invite-resend", windowMs: 60_000, maxRequests: 5 },
  inviteAccept: { name: "invite-accept", windowMs: 60_000, maxRequests: 20 },
  passwordReset: { name: "password-reset", windowMs: 60_000, maxRequests: 5 },
  signupAttempt: { name: "signup-attempt", windowMs: 60_000, maxRequests: 10 },
  confirmationResend: {
    name: "confirmation-resend",
    windowMs: 60_000,
    maxRequests: 5,
  },
} as const satisfies Record<string, RateLimitBucketConfig>;
