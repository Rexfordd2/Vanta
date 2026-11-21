/**
 * Analytics events describe what a browser reported, not what happened.
 *
 * Event names listed here assert a verified commercial outcome. The anonymous
 * ingest endpoint (`POST /api/events`) cannot verify them, so caller-supplied
 * copies are stored under a `_client_reported` name with `verified: false`.
 * Paid conversions are read only from `billing_customers`, which is written
 * solely by the signature-verified Stripe webhook.
 */

export const SERVER_AUTHORITATIVE_EVENT_NAMES: ReadonlySet<string> = new Set([
  "checkout_completed",
]);

export const CLIENT_REPORTED_SUFFIX = "_client_reported";

export const CLIENT_REPORTED_CHECKOUT_EVENT = `checkout_completed${CLIENT_REPORTED_SUFFIX}`;

/** Names that count as a client-side checkout success view, never as revenue. */
export const UNVERIFIED_CHECKOUT_SUCCESS_EVENT_NAMES: ReadonlySet<string> = new Set([
  "checkout_completed",
  CLIENT_REPORTED_CHECKOUT_EVENT,
]);

export function reclassifyUntrustedClientEvent<
  E extends { name: string; props?: Record<string, unknown> },
>(event: E): E {
  if (!SERVER_AUTHORITATIVE_EVENT_NAMES.has(event.name)) {
    return event;
  }
  return {
    ...event,
    name: `${event.name}${CLIENT_REPORTED_SUFFIX}`,
    props: {
      ...(event.props ?? {}),
      verified: false,
      reportedName: event.name,
    },
  };
}
