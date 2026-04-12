import Link from "next/link";
import { BRAND } from "@/config/brand";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-vanta-black flex flex-col">
      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-vanta-steel bg-vanta-black/95 px-6 backdrop-blur-sm">
        <Link
          href="/"
          className="font-mono font-bold text-sm uppercase tracking-widest text-vanta-white"
        >
          {BRAND.name}
        </Link>
        <nav className="flex items-center gap-6">
          <Link
            href="/sample-breakdown"
            className="hidden font-mono text-xs uppercase tracking-widest text-vanta-smoke transition-colors hover:text-vanta-white sm:block"
          >
            {BRAND.nav.marketing.demo}
          </Link>
          <Link
            href="/privacy"
            className="hidden font-mono text-xs uppercase tracking-widest text-vanta-smoke transition-colors hover:text-vanta-white md:block"
          >
            Privacy
          </Link>
          <Link
            href="/login"
            className="font-mono text-xs uppercase tracking-widest text-vanta-smoke transition-colors hover:text-vanta-white"
          >
            {BRAND.nav.marketing.login}
          </Link>
          <Link
            href="/beta"
            className="rounded-sm bg-signal-red px-4 py-2 font-mono text-xs uppercase tracking-widest text-vanta-white transition-colors hover:bg-signal-red/85"
          >
            {BRAND.nav.marketing.beta}
          </Link>
        </nav>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-vanta-steel px-6 py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
              {BRAND.name}
            </p>
            <p className="mt-2 text-sm text-vanta-ash">{BRAND.promise}</p>
          </div>

          <div className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-widest text-vanta-smoke">
            <Link href="/privacy" className="transition-colors hover:text-vanta-white focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black">
              Privacy
            </Link>
            <Link href="/terms" className="transition-colors hover:text-vanta-white focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black">
              Terms
            </Link>
            <Link href="/sample-breakdown" className="transition-colors hover:text-vanta-white focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black">
              Sample breakdown
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
