import type { Metadata } from "next";
import { BRAND } from "@/config/brand";
import { AthleteNav } from "@/components/nav/athlete-nav";
import { SkipToContent } from "@/components/shell/skip-to-content";

export const metadata: Metadata = {
  title: {
    default: BRAND.nav.athlete.home,
    template: `%s | ${BRAND.name}`,
  },
};

/**
 * Athlete app shell — framed column, shared gutters, fixed bottom nav.
 * Page files compose: header (optional) + `<main>` using `athleteMain*` helpers.
 */
export default function AthleteAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="app-shell-athlete min-h-screen bg-canvas text-fg antialiased">
      <SkipToContent ringOffset="canvas" />
      <div
        id="main-content"
        tabIndex={-1}
        className="app-shell-athlete-frame outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue/80 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
      >
        {children}
      </div>
      <AthleteNav />
    </div>
  );
}
