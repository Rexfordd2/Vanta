/**
 * Strip PII and raw media URLs from analytics props before persistence.
 * Conservative: drops suspicious keys and redacts string values that look like
 * emails, phones, or http(s) URLs (including signed storage URLs).
 */

const BLOCKED_KEY_PATTERN =
  /(email|e-?mail|phone|mobile|ssn|password|token|authorization|cookie|guardian|full.?name|first.?name|last.?name|display.?name|video.?url|signed.?url|storage.?url|playback.?url|thumbnail.?url|image.?url|img.?url|avatar.?url|artwork.?url|file.?url|raw.?url)/i;

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const URL_RE = /https?:\/\/[^\s"']+/i;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/;

const MAX_PROP_KEYS = 40;
const MAX_STRING_LEN = 200;
const MAX_DEPTH = 3;

function scrubString(value: string): string | null {
  if (EMAIL_RE.test(value) || URL_RE.test(value) || PHONE_RE.test(value)) {
    return "[redacted]";
  }
  if (value.length > MAX_STRING_LEN) {
    return value.slice(0, MAX_STRING_LEN);
  }
  return value;
}

function scrubValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return null;
  if (value == null) return value;
  if (typeof value === "string") return scrubString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => scrubValue(item, depth + 1));
  }
  if (typeof value === "object") {
    return scrubProps(value as Record<string, unknown>, depth + 1);
  }
  return null;
}

export function scrubProps(
  props: Record<string, unknown>,
  depth = 0
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [key, raw] of Object.entries(props)) {
    if (count >= MAX_PROP_KEYS) break;
    if (BLOCKED_KEY_PATTERN.test(key)) continue;
    const scrubbed = scrubValue(raw, depth);
    if (scrubbed === undefined) continue;
    out[key] = scrubbed;
    count += 1;
  }
  return out;
}

/** Sanitize a batch of queued analytics events. */
export function sanitizeAnalyticsEvents<
  T extends { name: string; props: Record<string, unknown> },
>(events: T[]): T[] {
  return events.map((event) => ({
    ...event,
    props: scrubProps(event.props ?? {}),
  }));
}
