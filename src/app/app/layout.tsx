import type { Metadata } from "next";
import { BRAND } from "@/config/brand";
import { AthleteNav } from "@/components/nav/athlete-nav";

export const metadata: Metadata = {
  title: {
    default: "Athlete",
    template: `%s | ${BRAND.name}`,
  },
};

/**
 * Athlete app shell.
 * Mobile-first: max 430px on phone, centered and full on larger screens.
 * Fixed bottom nav + scrollable main area.
 */
export default function AthleteAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-vanta-black">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:rounded-sm focus:px-4 focus:py-2 focus:bg-vanta-black focus:text-vanta-white focus:ring-2 focus:ring-signal-blue focus:ring-offset-2 focus:ring-offset-vanta-black focus:outline-none"
      >
        Skip to main content
      </a>
      {/* Main scrollable area with bottom padding for the nav bar */}
      <div id="main-content" tabIndex={-1} className="container-athlete min-h-screen flex flex-col pb-28">
        {children}
      </div>

      {/* Fixed bottom navigation */}
      <AthleteNav />
    </div>
  );
}
