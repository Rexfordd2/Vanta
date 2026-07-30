import Link from "next/link";
import { BRAND } from "@/config/brand";
import {
  marketingHeroPrimaryLinkClasses,
  marketingHeroSecondaryLinkClasses,
} from "@/components/ui/button";
import { CheckoutCompletedBeacon } from "@/components/marketing/funnel-analytics";
import { FOUNDING_COACH_PLAN_KEY } from "@/modules/billing/plans";

export const metadata = {
  title: "Subscription confirmed — Vanta",
  description:
    "Your founding coach subscription is active. Onboarding and athlete seats follow shortly.",
  robots: { index: false },
};

interface Props {
  searchParams: Promise<{ session_id?: string }>;
}

export default async function CheckoutSuccessPage({ searchParams }: Props) {
  const { session_id: stripeSessionId } = await searchParams;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col items-center gap-8 px-6 py-24 text-center">
      <CheckoutCompletedBeacon
        planKey={FOUNDING_COACH_PLAN_KEY}
        stripeSessionId={stripeSessionId}
      />
      <div className="flex h-16 w-16 items-center justify-center rounded-sm border border-signal-green/40 bg-signal-green/10">
        <span className="font-mono text-2xl text-signal-green">✓</span>
      </div>

      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-signal-green">
          Confirmed
        </p>
        <h1 className="mt-3 text-4xl font-bold text-vanta-white">
          You&rsquo;re in — Coach OS is next.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          Your {BRAND.name} founding coach subscription is active. We&rsquo;ll reach out within
          one business day to onboard your program, configure roster seats, and get athletes
          capturing reps.
        </p>
      </div>

      <div className="surface w-full rounded-sm p-6 text-left">
        <p className="label mb-4">What happens next</p>
        <ol className="flex flex-col gap-3">
          {[
            "Check your inbox — receipt and onboarding details are on their way.",
            "We'll schedule a short setup call to tune Coach OS for your staff.",
            "Invite athletes from Roster so uploads flow into your review queue.",
            "Your included athlete seats are ready — add them at your own pace.",
          ].map((step, i) => (
            <li key={step} className="flex gap-3 text-sm text-vanta-ash">
              <span className="font-mono text-xs text-vanta-smoke mt-0.5 w-4 shrink-0">
                0{i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-wrap justify-center gap-4">
        <Link href="/coach" className={marketingHeroPrimaryLinkClasses()}>
          Open Coach OS
        </Link>
        <Link href="/" className={marketingHeroSecondaryLinkClasses()}>
          Back to Home
        </Link>
      </div>

      <p className="text-xs text-vanta-smoke">
        Questions? Reply to your receipt email or contact us at{" "}
        <a
          href={`mailto:founders@${BRAND.url.replace(/^https?:\/\//, "")}`}
          className="text-vanta-ash hover:text-vanta-white transition-colors"
        >
          founders@{BRAND.url.replace(/^https?:\/\//, "")}
        </a>
      </p>
    </section>
  );
}
