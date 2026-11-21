import Link from "next/link";
import { BRAND } from "@/config/brand";
import {
  marketingHeroPrimaryLinkClasses,
  marketingHeroSecondaryLinkClasses,
} from "@/components/ui/button";
import { CheckoutCompletedBeacon } from "@/components/marketing/funnel-analytics";
import {
  confirmCheckoutSession,
  type CheckoutConfirmation,
} from "@/modules/billing/checkout-verification";

export const metadata = {
  title: "Checkout status — Vanta",
  description: "Status of a Vanta founding coach checkout.",
  robots: { index: false },
};

interface Props {
  searchParams: Promise<{ session_id?: string | string[] }>;
}

const SUPPORT_EMAIL = `founders@${BRAND.url.replace(/^https?:\/\//, "")}`;

function SupportLine({ lead }: { lead: string }) {
  return (
    <p className="text-xs text-vanta-smoke">
      {lead}{" "}
      <a
        href={`mailto:${SUPPORT_EMAIL}`}
        className="text-vanta-ash hover:text-vanta-white transition-colors"
      >
        {SUPPORT_EMAIL}
      </a>
    </p>
  );
}

function StatusMark({ tone, glyph }: { tone: "green" | "neutral"; glyph: string }) {
  const classes =
    tone === "green"
      ? "border-signal-green/40 bg-signal-green/10 text-signal-green"
      : "border-vanta-steel bg-vanta-steel/10 text-vanta-smoke";
  return (
    <div
      aria-hidden="true"
      className={`flex h-16 w-16 items-center justify-center rounded-sm border ${classes}`}
    >
      <span className="font-mono text-2xl">{glyph}</span>
    </div>
  );
}

function ConfirmedState({
  confirmation,
}: {
  confirmation: Extract<CheckoutConfirmation, { state: "confirmed" }>;
}) {
  return (
    <>
      <CheckoutCompletedBeacon
        planKey={confirmation.planKey}
        stripeSessionId={confirmation.sessionId}
      />
      <StatusMark tone="green" glyph="✓" />
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-signal-green">
          Confirmed by Stripe
        </p>
        <h1 className="mt-3 text-4xl font-bold text-vanta-white">
          Your {confirmation.planName} subscription has started.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          Stripe reports this checkout as complete and paid.
        </p>
      </div>

      <div className="surface w-full rounded-sm p-6 text-left">
        <p className="label mb-4">What happens next</p>
        <ol className="flex flex-col gap-3">
          {[
            "Open Coach OS with the account you were signed in to at checkout.",
            `If Coach OS does not show your plan, email ${SUPPORT_EMAIL} with the address you used at checkout so the team can link it.`,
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

      <SupportLine lead="Questions? Contact us at" />
    </>
  );
}

function ProcessingState() {
  return (
    <>
      <StatusMark tone="neutral" glyph="…" />
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
          Payment processing
        </p>
        <h1 className="mt-3 text-4xl font-bold text-vanta-white">
          Your payment has not settled yet.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          Stripe received this checkout, but the payment is still processing. Your
          subscription starts only after Stripe confirms the payment. You can reload this
          page later to check again.
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-4">
        <Link href="/" className={marketingHeroSecondaryLinkClasses()}>
          Back to Home
        </Link>
      </div>

      <SupportLine lead="Questions about this checkout? Contact us at" />
    </>
  );
}

function UnconfirmedState() {
  return (
    <>
      <StatusMark tone="neutral" glyph="?" />
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
          Checkout not confirmed
        </p>
        <h1 className="mt-3 text-4xl font-bold text-vanta-white">
          We can&rsquo;t confirm a checkout from this link.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          This page could not verify a completed {BRAND.name} checkout with Stripe, so it
          cannot show a subscription, payment, or account status. Opening this page does
          not start a subscription.
        </p>
      </div>

      <div className="surface w-full rounded-sm p-6 text-left">
        <p className="label mb-3">Not ready for checkout?</p>
        <p className="text-sm leading-relaxed text-vanta-ash">
          Use the beta form to request Coach OS access first.
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-4">
        <Link href="/beta" className={marketingHeroPrimaryLinkClasses()}>
          Join the Beta
        </Link>
        <Link href="/" className={marketingHeroSecondaryLinkClasses()}>
          Back to Home
        </Link>
      </div>

      <SupportLine lead="If you completed a checkout and expected a confirmation, contact us at" />
    </>
  );
}

export default async function CheckoutSuccessPage({ searchParams }: Props) {
  const { session_id: rawSessionId } = await searchParams;
  const confirmation = await confirmCheckoutSession(rawSessionId);

  return (
    <section
      className="mx-auto flex w-full max-w-2xl flex-col items-center gap-8 px-6 py-24 text-center"
      data-checkout-state={confirmation.state}
    >
      {confirmation.state === "confirmed" ? (
        <ConfirmedState confirmation={confirmation} />
      ) : confirmation.state === "processing" ? (
        <ProcessingState />
      ) : (
        <UnconfirmedState />
      )}
    </section>
  );
}
