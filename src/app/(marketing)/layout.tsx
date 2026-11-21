import Link from "next/link";
import { BRAND } from "@/config/brand";
import { SkipToContent } from "@/components/shell/skip-to-content";
import { MarketingSectionsNav } from "@/components/marketing/marketing-sections-nav";
import { AthleteHouzeReturnBar } from "@/components/marketing/athlete-houze-return-bar";
import { cn } from "@/lib/utils";
import {
  marketingHeaderBetaCtaClasses,
  marketingLogoLinkClasses,
  marketingTextLinkClasses,
  focusRingClass,
} from "@/components/ui/button";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const navMuted = marketingTextLinkClasses();
  const panelLink = cn(
    navMuted,
    "w-full justify-start rounded-none px-4 py-3 text-left normal-case tracking-normal border-b border-vanta-steel/40 last:border-b-0"
  );

  return (
    <div className="flex min-h-screen flex-col bg-vanta-black">
      <SkipToContent
        targetId="marketing-main"
        ringOffset="canvas"
        className="focus:bg-vanta-charcoal focus:text-vanta-white focus:ring-offset-vanta-black"
      />
      <AthleteHouzeReturnBar />
      <header
        className="sticky top-0 z-40 flex h-16 items-center justify-between gap-4 border-b border-vanta-steel bg-vanta-black/95 px-4 backdrop-blur-sm sm:px-6"
        aria-label="Marketing header"
      >
        <Link href="/" className={cn(marketingLogoLinkClasses(), "min-w-0 shrink")}>
          {BRAND.name}
        </Link>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-3 sm:gap-5">
          <MarketingSectionsNav />

          {/* Not `relative`: the panel anchors to the sticky header so it stays on screen on narrow phones. */}
          <details className="md:hidden">
            <summary
              aria-label="More pages: demo, privacy, and terms"
              className={cn(
                "flex min-h-[2.75rem] cursor-pointer list-none items-center justify-center rounded-sm border border-vanta-steel/90 bg-vanta-obsidian/90 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-vanta-ash shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition-colors hover:border-vanta-iron hover:text-vanta-white",
                "[&::-webkit-details-marker]:hidden",
                focusRingClass
              )}
            >
              More
            </summary>
            <div
              role="group"
              aria-label="Site links"
              className="absolute left-4 right-4 top-[calc(100%+0.35rem)] z-50 flex flex-col sm:left-auto sm:right-6 sm:w-[17rem] rounded-sm border border-vanta-steel bg-vanta-black py-1 shadow-[0_18px_56px_-14px_rgb(0_0_0/0.88)]"
            >
              <Link
                href="/sample-breakdown"
                className={panelLink}
              >
                {BRAND.nav.marketing.demo}
              </Link>
              <Link href="/privacy" className={panelLink}>
                Privacy
              </Link>
              <Link href="/terms" className={panelLink}>
                Terms
              </Link>
            </div>
          </details>

          <nav
            className="flex shrink-0 items-center gap-3 sm:gap-4"
            aria-label="Account actions"
          >
            <Link href="/login" className={navMuted}>
              {BRAND.nav.marketing.login}
            </Link>
            <Link href="/beta" className={marketingHeaderBetaCtaClasses()}>
              {BRAND.nav.marketing.beta}
            </Link>
          </nav>
        </div>
      </header>
      <main
        id="marketing-main"
        tabIndex={-1}
        className="flex-1 outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue/80 focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
      >
        {children}
      </main>
      <footer className="border-t border-vanta-steel px-6 py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
              {BRAND.name}
            </p>
            <p className="mt-2 text-sm text-vanta-ash">{BRAND.promise}</p>
          </div>

          <div className="flex flex-wrap gap-4">
            <Link href="/privacy" className={navMuted}>
              Privacy
            </Link>
            <Link href="/terms" className={navMuted}>
              Terms
            </Link>
            <Link href="/sample-breakdown" className={navMuted}>
              Sample breakdown
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
