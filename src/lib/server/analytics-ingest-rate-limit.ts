/**
 * Best-effort rate limit for POST /api/events (anonymous ingest).
 *
 * Implementation: fixed window, in-memory, keyed by client IP from proxy headers.
 * On serverless (e.g. Vercel), each instance has its own map — limits are per-instance,
 * not global. Good enough to blunt casual abuse in closed beta; for public launch
 * consider a shared store (e.g. Redis / Upstash) or edge + KV.
 */

const WINDOW_MS = 60_000;
/** Max accepted POSTs per IP per window (per runtime instance). */
const MAX_REQUESTS_PER_WINDOW = 120;
const MAX_TRACKED_IPS = 2_000;

type Bucket = { count: number; windowStart: number };

const buckets = new Map<string, Bucket>();

/** Clears in-memory buckets (for unit tests; safe no-op in production if never called). */
export function resetAnalyticsIngestRateLimitState(): void {
  buckets.clear();
}

function pruneStale(now: number): void {
  if (buckets.size <= MAX_TRACKED_IPS) return;
  for (const [ip, b] of buckets) {
    if (now - b.windowStart > WINDOW_MS * 2) {
      buckets.delete(ip);
    }
  }
  if (buckets.size <= MAX_TRACKED_IPS) return;
  const sorted = [...buckets.entries()].sort(
    (a, b) => a[1].windowStart - b[1].windowStart
  );
  const drop = Math.ceil(sorted.length * 0.25);
  for (let i = 0; i < drop; i++) {
    buckets.delete(sorted[i]![0]);
  }
}

/** Prefer first client IP from X-Forwarded-For (Vercel/proxies). */
export function getIngestClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number };

/**
 * Returns whether this IP may perform one ingest POST.
 * When not allowed, includes suggested Retry-After seconds (ceil of window remainder).
 */
export function checkAnalyticsIngestRateLimit(ip: string): RateLimitResult {
  const now = Date.now();
  pruneStale(now);

  const b = buckets.get(ip);
  if (!b || now - b.windowStart >= WINDOW_MS) {
    buckets.set(ip, { count: 1, windowStart: now });
    return { allowed: true };
  }

  if (b.count >= MAX_REQUESTS_PER_WINDOW) {
    const retryAfterMs = WINDOW_MS - (now - b.windowStart);
    const retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
    return { allowed: false, retryAfterSec };
  }

  b.count += 1;
  return { allowed: true };
}
