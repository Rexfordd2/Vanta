import Link from "next/link";
import { BRAND } from "@/config/brand";
import { Badge } from "@/components/ui/badge";
import { ScoreChip } from "@/components/ui/score-chip";
import { CheckoutButton } from "@/components/marketing/checkout-button";
import { BillingCheckoutFootnote } from "@/components/marketing/billing-checkout-footnote";
import { getBillingLaunchOffer } from "@/modules/billing/service";
import { MARKETING_COPY } from "@/modules/marketing/content";

export const metadata = {
  title: "Coach-first movement feedback",
  description:
    "Give every athlete clearer movement feedback without slowing training down.",
};

export default function HomePage() {
  const { plan, readiness } = getBillingLaunchOffer();

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-24 px-6 pb-24 pt-20">
      <section className="grid gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
        <div className="max-w-3xl">
          <Badge variant="info" className="mb-6">
            {MARKETING_COPY.hero.eyebrow}
          </Badge>
          <h1 className="max-w-4xl text-5xl font-bold leading-[0.95] tracking-tight text-vanta-white sm:text-6xl lg:text-7xl">
            {MARKETING_COPY.hero.headline}
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-vanta-ash sm:text-xl">
            {MARKETING_COPY.hero.subheadline}
          </p>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link
              href="/beta"
              className="rounded-sm bg-signal-red px-8 py-4 font-mono text-sm font-bold uppercase tracking-widest text-vanta-white transition-colors hover:bg-signal-red/85"
            >
              {MARKETING_COPY.hero.primaryCta}
            </Link>
            <Link
              href="/sample-breakdown"
              className="rounded-sm border border-vanta-steel px-8 py-4 font-mono text-sm uppercase tracking-widest text-vanta-ash transition-colors hover:border-vanta-ash hover:text-vanta-white"
            >
              {MARKETING_COPY.hero.secondaryCta}
            </Link>
          </div>
        </div>

        <div className="surface rounded-sm p-6">
          <p className="label mb-4">Why coaches care</p>
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
            {MARKETING_COPY.hero.supportingPoints.map((point, index) => (
              <div key={point} className="border border-vanta-steel/80 p-4">
                <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
                  0{index + 1}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-vanta-white">
                  {point}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-10 border-t border-vanta-steel pt-16 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="label mb-4">Problem</p>
          <h2 className="max-w-xl text-3xl text-vanta-white sm:text-4xl">
            {MARKETING_COPY.problem.title}
          </h2>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-vanta-ash">
            {MARKETING_COPY.problem.intro}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {MARKETING_COPY.problem.items.map((item) => (
            <div key={item.title} className="surface p-5">
              <p className="font-mono text-xs uppercase tracking-widest text-signal-red">
                {item.title}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-vanta-ash">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-8 border-t border-vanta-steel pt-16">
        <div className="max-w-2xl">
          <p className="label mb-4">How it works</p>
          <h2 className="text-3xl text-vanta-white sm:text-4xl">
            Certainty for coaches, confidence for athletes.
          </h2>
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {MARKETING_COPY.howItWorks.map((item) => (
            <div key={item.step} className="surface p-6">
              <p className="font-mono text-xs uppercase tracking-widest text-signal-blue">
                Step {item.step}
              </p>
              <h3 className="mt-3 text-xl text-vanta-white">{item.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-vanta-ash">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-6 border-t border-vanta-steel pt-16 lg:grid-cols-2">
        <div className="surface p-6">
          <p className="label mb-4 text-signal-blue">What coaches get</p>
          <h2 className="text-3xl text-vanta-white">A clearer correction system.</h2>
          <div className="mt-6 flex flex-col gap-4">
            {MARKETING_COPY.coachBenefits.map((item) => (
              <div key={item} className="border border-vanta-steel/80 p-4">
                <p className="text-sm leading-relaxed text-vanta-ash">{item}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="surface p-6">
          <p className="label mb-4 text-signal-green">What athletes get</p>
          <h2 className="text-3xl text-vanta-white">
            Feedback they can use on the next rep.
          </h2>
          <div className="mt-6 flex flex-col gap-4">
            {MARKETING_COPY.athleteBenefits.map((item) => (
              <div key={item} className="border border-vanta-steel/80 p-4">
                <p className="text-sm leading-relaxed text-vanta-ash">{item}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-8 border-t border-vanta-steel pt-16 lg:grid-cols-[1fr_1fr]">
        <div>
          <p className="label mb-4">{MARKETING_COPY.trials.title}</p>
          <h2 className="text-3xl text-vanta-white sm:text-4xl">
            Turn correction into a repeatable athlete loop.
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-vanta-ash">
            {MARKETING_COPY.trials.description}
          </p>
        </div>
        <div className="surface p-6">
          <div className="grid gap-4">
            {MARKETING_COPY.trials.items.map((item, index) => (
              <div key={item} className="flex gap-4 border border-vanta-steel/80 p-4">
                <div className="flex h-8 w-8 items-center justify-center border border-vanta-steel font-mono text-xs text-vanta-smoke">
                  {index + 1}
                </div>
                <p className="text-sm leading-relaxed text-vanta-ash">{item}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-8 border-t border-vanta-steel pt-16 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="label mb-4">Proof</p>
          <h2 className="text-3xl text-vanta-white sm:text-4xl">
            {MARKETING_COPY.proof.title}
          </h2>
          <div className="mt-8 flex flex-wrap gap-6">
            {MARKETING_COPY.proof.stats.map((stat) => (
              <div key={stat.label} className="min-w-[150px]">
                <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
                  {stat.label}
                </p>
                <p className="mt-2 text-xl text-vanta-white">{stat.value}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-4">
          <div className="surface p-6">
            <p className="label mb-4">Believable demo output</p>
            <div className="flex items-center gap-5">
              <ScoreChip score={84} size="lg" showBand />
              <div>
                <p className="text-sm font-medium text-vanta-white">
                  First-step acceleration sample
                </p>
                <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
                  Primary fault: heel stays down too long. Correction cue:
                  &nbsp;&ldquo;Punch out and push the turf away.&rdquo;
                </p>
              </div>
            </div>
          </div>
          {MARKETING_COPY.proof.quotes.map((quote) => (
            <blockquote key={quote.speaker} className="surface p-6">
              <p className="label mb-3">{quote.speaker}</p>
              <p className="text-base leading-relaxed text-vanta-white">
                &ldquo;{quote.body}&rdquo;
              </p>
            </blockquote>
          ))}
        </div>
      </section>

      <section className="grid gap-8 border-t border-vanta-steel pt-16 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="label mb-4">Beta offer</p>
          <h2 className="text-3xl text-vanta-white sm:text-4xl">
            Start with one coach account and scale athlete seats under it.
          </h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-vanta-ash">
            {MARKETING_COPY.betaOffer.body}
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            {readiness.status === "ready" ? (
              <div className="flex flex-col items-start gap-0">
                <CheckoutButton
                  planKey={plan.key}
                  label={`${BRAND.cta.beta} — ${plan.priceLabel}`}
                  source="landing_beta_offer"
                />
                <BillingCheckoutFootnote readiness={readiness} />
              </div>
            ) : (
              <Link
                href="/beta"
                className="rounded-sm bg-signal-red px-8 py-4 font-mono text-sm font-bold uppercase tracking-widest text-vanta-white transition-colors hover:bg-signal-red/85"
              >
                {BRAND.cta.beta}
              </Link>
            )}
            <Link
              href="/sample-breakdown"
              className="rounded-sm border border-vanta-steel px-8 py-4 font-mono text-sm uppercase tracking-widest text-vanta-ash transition-colors hover:border-vanta-ash hover:text-vanta-white"
            >
              {BRAND.cta.seeDemo}
            </Link>
          </div>
        </div>

        <div className="surface p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Badge variant="warning">{MARKETING_COPY.betaOffer.name}</Badge>
              <p className="mt-4 text-3xl font-semibold text-vanta-white">
                {plan.priceLabel}
              </p>
            </div>
            <div className="text-right">
              <p className="label">Included</p>
              <p className="mt-2 text-lg text-vanta-white">
                {plan.includedAthleteSeats} athlete seats
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-3">
            {plan.features.map((feature) => (
              <div key={feature} className="border border-vanta-steel/80 p-4">
                <p className="text-sm leading-relaxed text-vanta-ash">{feature}</p>
              </div>
            ))}
          </div>
          <p className="mt-5 text-xs text-vanta-smoke">
            {MARKETING_COPY.betaOffer.disclaimer}
          </p>
        </div>
      </section>
    </section>
  );
}
