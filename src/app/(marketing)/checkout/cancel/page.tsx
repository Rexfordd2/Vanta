import Link from "next/link";

export const metadata = {
  title: "Checkout cancelled — Vanta",
  description: "Your checkout was cancelled. You can try again anytime.",
  robots: { index: false },
};

export default function CheckoutCancelPage() {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col items-center gap-8 px-6 py-24 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-sm border border-vanta-steel bg-vanta-steel/10">
        <span className="font-mono text-2xl text-vanta-smoke">×</span>
      </div>

      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
          Cancelled
        </p>
        <h1 className="mt-3 text-4xl font-bold text-vanta-white">
          No charge was made.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          You cancelled before completing checkout. Your card was not charged.
          You can come back and start the founding cohort whenever you&rsquo;re ready.
        </p>
      </div>

      <div className="surface w-full rounded-sm p-6 text-left">
        <p className="label mb-3">Not ready for checkout?</p>
        <p className="text-sm leading-relaxed text-vanta-ash">
          Use the beta request form to get on our list first. We review every
          request directly and can answer questions before you commit.
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-4">
        <Link
          href="/beta"
          className="rounded-sm bg-signal-red px-8 py-4 font-mono text-sm font-bold uppercase tracking-widest text-vanta-white transition-colors hover:bg-signal-red/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        >
          Back to Beta Page
        </Link>
        <Link
          href="/sample-breakdown"
          className="rounded-sm border border-vanta-steel px-8 py-4 font-mono text-sm uppercase tracking-widest text-vanta-ash transition-colors hover:border-vanta-ash hover:text-vanta-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        >
          See a Sample Rep
        </Link>
      </div>
    </section>
  );
}
