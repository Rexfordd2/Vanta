import Link from "next/link";
import { BRAND } from "@/config/brand";

export const metadata = {
  title: "Subscription confirmed — Vanta",
  description: "Your Founding Coach Beta subscription is confirmed.",
  robots: { index: false },
};

export default function CheckoutSuccessPage() {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col items-center gap-8 px-6 py-24 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-sm border border-signal-green/40 bg-signal-green/10">
        <span className="font-mono text-2xl text-signal-green">✓</span>
      </div>

      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-signal-green">
          Confirmed
        </p>
        <h1 className="mt-3 text-4xl font-bold text-vanta-white">
          You&rsquo;re in the founding cohort.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          Your {BRAND.name} Founding Coach Beta subscription is active. We&rsquo;ll reach out
          within one business day to onboard your program and set up athlete seats.
        </p>
      </div>

      <div className="surface w-full rounded-sm p-6 text-left">
        <p className="label mb-4">What happens next</p>
        <ol className="flex flex-col gap-3">
          {[
            "Check your inbox — a receipt and onboarding email are on their way.",
            "We'll schedule a 20-minute setup call to configure your coach workspace.",
            "You'll invite your first athletes directly from the coach dashboard.",
            "Your 25 athlete seats are ready — add them at your own pace.",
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
        <Link
          href="/coach"
          className="rounded-sm bg-signal-red px-8 py-4 font-mono text-sm font-bold uppercase tracking-widest text-vanta-white transition-colors hover:bg-signal-red/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        >
          Open Coach Dashboard
        </Link>
        <Link
          href="/"
          className="rounded-sm border border-vanta-steel px-8 py-4 font-mono text-sm uppercase tracking-widest text-vanta-ash transition-colors hover:border-vanta-ash hover:text-vanta-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        >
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
