import type { BillingReadiness } from "@/modules/billing/plans";

/**
 * Shown under Stripe checkout CTAs when checkout works but post-payment
 * automation is not fully wired yet.
 */
export function BillingCheckoutFootnote({
  readiness,
}: {
  readiness: BillingReadiness;
}) {
  if (readiness.status !== "ready" || readiness.webhookConfigured) {
    return null;
  }

  return (
    <p
      className="mt-3 text-xs text-signal-amber leading-relaxed max-w-md"
      role="status"
    >
      Billing notice: Stripe webhooks are not configured yet. After you pay,
      account activation in Vanta may require a manual step until{" "}
      <code className="font-mono text-[10px]">STRIPE_WEBHOOK_SECRET</code> is
      set and <code className="font-mono text-[10px]">POST /api/webhooks/stripe</code>{" "}
      is registered in Stripe.
    </p>
  );
}
