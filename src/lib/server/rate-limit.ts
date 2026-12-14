/**
 * Best-effort fixed-window rate limiter (in-memory, per serverless instance).
 * Suitable for closed-beta abuse blunt force; public launch should use shared store.
 */

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number };

export type RateLimitBucketConfig = {
  /** Unique namespace so routes do not share counters. */
  name: string;
  windowMs: number;
  maxRequests: number;
  maxTrackedKeys?: number;
};

type Bucket = { count: number; windowStart: number };

const stores = new Map<string, Map<string, Bucket>>();

function getStore(name: string): Map<string, Bucket> {
  let store = stores.get(name);
  if (!store) {
    store = new Map();
    stores.set(name, store);
  }
  return store;
}

/** Clears all or one named limiter (tests). */
export function resetRateLimitState(name?: string): void {
  if (name) {
    stores.get(name)?.clear();
    return;
  }
  stores.clear();
}

function pruneStale(
  buckets: Map<string, Bucket>,
  now: number,
  windowMs: number,
  maxTracked: number
): void {
  if (buckets.size <= maxTracked) return;
  for (const [key, b] of buckets) {
    if (now - b.windowStart > windowMs * 2) {
      buckets.delete(key);
    }
  }
  if (buckets.size <= maxTracked) return;
  const sorted = [...buckets.entries()].sort(
    (a, b) => a[1].windowStart - b[1].windowStart
  );
  const drop = Math.ceil(sorted.length * 0.25);
  for (let i = 0; i < drop; i++) {
    buckets.delete(sorted[i]![0]);
  }
}

/** Prefer first client IP from X-Forwarded-For (Vercel/proxies). */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export function checkRateLimit(
  key: string,
  config: RateLimitBucketConfig
): RateLimitResult {
  const now = Date.now();
  const buckets = getStore(config.name);
  const maxTracked = config.maxTrackedKeys ?? 2_000;
  pruneStale(buckets, now, config.windowMs, maxTracked);

  const b = buckets.get(key);
  if (!b || now - b.windowStart >= config.windowMs) {
    buckets.set(key, { count: 1, windowStart: now });
    return { allowed: true };
  }

  if (b.count >= config.maxRequests) {
    const retryAfterMs = config.windowMs - (now - b.windowStart);
    const retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
    return { allowed: false, retryAfterSec };
  }

  b.count += 1;
  return { allowed: true };
}

/** Conservative per-route defaults for closed beta. */
export const RATE_LIMITS = {
  events: { name: "events", windowMs: 60_000, maxRequests: 120 },
  auth: { name: "auth", windowMs: 60_000, maxRequests: 20 },
  invite: { name: "invite", windowMs: 60_000, maxRequests: 10 },
  analyze: { name: "analyze", windowMs: 60_000, maxRequests: 30 },
  checkout: { name: "checkout", windowMs: 60_000, maxRequests: 10 },
  uploadInit: { name: "upload-init", windowMs: 60_000, maxRequests: 30 },
  privacyRequest: { name: "privacy-request", windowMs: 60_000, maxRequests: 5 },
  /** Athlete Houze pairing and disconnect from Settings. */
  athleteHouzeLink: { name: "athlete-houze-link", windowMs: 60_000, maxRequests: 5 },
  /** Bounded signed-URL minting for private rep playback. */
  playback: { name: "playback", windowMs: 60_000, maxRequests: 40 },
} as const satisfies Record<string, RateLimitBucketConfig>;

export function rateLimitResponse(retryAfterSec: number): Response {
  return Response.json(
    { error: "Too many requests. Try again later." },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSec) },
    }
  );
}
