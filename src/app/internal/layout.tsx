import { BRAND } from "@/config/brand";
import { SkipToContent } from "@/components/shell/skip-to-content";
import { InternalToolsNav } from "@/components/shell/internal-tools-nav";

/**
 * Internal tools shell — shared skip link, sticky wayfinding strip, single main landmark.
 */
export default function InternalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-vanta-black text-vanta-white antialiased">
      <SkipToContent
        targetId="internal-main"
        ringOffset="canvas"
        className="focus:bg-vanta-charcoal focus:text-vanta-white focus:ring-offset-vanta-black"
      />
      <header className="sticky top-0 z-40 border-b border-vanta-steel/85 bg-vanta-black/96 backdrop-blur-[2px] px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-content flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.2em] text-vanta-smoke">
            Internal · {BRAND.name}
          </span>
          <InternalToolsNav />
        </div>
      </header>
      <main
        id="internal-main"
        tabIndex={-1}
        className="outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue/80 focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
      >
        {children}
      </main>
    </div>
  );
}
