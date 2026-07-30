/**
 * Analytics ingest rate limit — thin wrapper over shared rate-limit module
 * (preserves existing import paths and tests).
 */

import {
  checkRateLimit,
  getClientIp,
  RATE_LIMITS,
  resetRateLimitState,
  type RateLimitResult,
} from "@/lib/server/rate-limit";

export type { RateLimitResult };

export function resetAnalyticsIngestRateLimitState(): void {
  resetRateLimitState(RATE_LIMITS.events.name);
}

export function getIngestClientIp(request: Request): string {
  return getClientIp(request);
}

export function checkAnalyticsIngestRateLimit(ip: string): RateLimitResult {
  return checkRateLimit(ip, RATE_LIMITS.events);
}
