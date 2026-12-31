import { Badge } from "@/components/ui/badge";
import { BetaLeadForm } from "@/components/marketing/beta-lead-form";
import { CheckoutButton } from "@/components/marketing/checkout-button";
import { BillingCheckoutFootnote } from "@/components/marketing/billing-checkout-footnote";
import { getPublicPriceCopy } from "@/modules/billing/plans";
import { getBillingLaunchOffer } from "@/modules/billing/service";
import { MARKETING_COPY } from "@/modules/marketing/content";

export const metadata = {
  title: "Join the Vanta Beta — Vanta",
  description:
    "Request early access for your team. Planned founding coach price: $149/mo with 25 athlete seats. Requesting access is free.",
};

export default function BetaPage() {
  const { plan, readiness } = getBillingLaunchOffer();
  const priceCopy = getPublicPriceCopy(plan, readiness);

  return (
    <section className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-20 lg:grid-cols-[1fr_1.05fr]">
      <div className="surface h-fit p-6">
        <Badge variant="warning" className="mb-6">
          {MARKETING_COPY.betaOffer.name}
        </Badge>
        <h1 className="text-4xl font-bold text-vanta-white sm:text-5xl">
          Join the Vanta beta — coaching intelligence for your whole roster.
        </h1>
        <p className="mt-5 text-base leading-relaxed text-vanta-ash">
          A coach subscription with 25 athlete seats. Request early
          access for your team: faster movement feedback, coach review and
          override, and a shared view of correction quality.
        </p>

        <div className="mt-8 grid gap-4">
          <div className="border border-vanta-steel p-5">
            <p className="label">Founding Coach Beta</p>
            <p className="mt-2 text-3xl font-semibold text-vanta-white">
              {priceCopy.price}
            </p>
            <p className="mt-2 text-sm text-vanta-white">{priceCopy.note}</p>
            <p className="mt-2 text-sm text-vanta-ash">
              {plan.includedAthleteSeats} athlete seats included under one coach
              account.
            </p>
          </div>

          {plan.features.map((feature) => (
            <div key={feature} className="border border-vanta-steel p-4">
              <p className="text-sm leading-relaxed text-vanta-ash">{feature}</p>
            </div>
          ))}
        </div>

        {readiness.status === "ready" ? (
          <div className="mt-8">
            <p className="label mb-3">Start now</p>
            <CheckoutButton
              planKey={plan.key}
              label={`Start with ${plan.name} — ${plan.priceLabel}`}
              source="beta_page_offer"
            />
            <BillingCheckoutFootnote readiness={readiness} />
            <p className="mt-3 text-xs text-vanta-smoke">
              Secure checkout via Stripe. Cancel anytime. No setup fees.
            </p>
          </div>
        ) : (
          <div className="mt-8 border border-vanta-steel bg-vanta-black/50 p-5">
            <p className="label mb-3">Billing</p>
            <p className="text-sm leading-relaxed text-vanta-ash">
              Submit the form and we&rsquo;ll review your request. If a paid plan
              opens, you will see the price and terms before you pay anything.
            </p>
          </div>
        )}
      </div>

      <div className="surface p-6 sm:p-8">
        <p className="label mb-4">Request Coach Access</p>
        <h2 className="text-3xl text-vanta-white">Tell us about your program.</h2>
        <p className="mt-4 text-sm leading-relaxed text-vanta-ash">
          Start with the athlete app or request Coach OS access for your staff. We
          triage by sport, roster size, and coaching need — no generic blast.
        </p>

        <div className="mt-8">
          <BetaLeadForm />
        </div>

        {readiness.status === "ready" && (
          <div className="mt-6 border-t border-vanta-steel/60 pt-6">
            <p className="text-xs text-vanta-smoke mb-3">
              Ready to start immediately? Skip the form.
            </p>
            <CheckoutButton
              planKey={plan.key}
              label="Go straight to checkout →"
              source="beta_page_form_bypass"
              className="rounded-sm border border-signal-red/60 bg-transparent px-6 py-3 font-mono text-xs uppercase tracking-widest text-signal-red transition-colors hover:bg-signal-red/10 disabled:opacity-50 disabled:cursor-not-allowed"
            />
            <BillingCheckoutFootnote readiness={readiness} />
          </div>
        )}

        <p className="mt-6 text-xs text-vanta-smoke">
          We review founding coach requests directly and usually respond within
          two business days.
        </p>
      </div>
    </section>
  );
}
