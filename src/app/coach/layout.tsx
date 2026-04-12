import type { Metadata } from "next";
import { BRAND } from "@/config/brand";
import { CoachWorkspaceProvider } from "@/components/coach/coach-workspace-provider";
import { CoachSidebar } from "@/components/nav/coach-nav";

export const metadata: Metadata = {
  title: {
    default: "Coach",
    template: `%s | ${BRAND.name} Coach`,
  },
};

/**
 * Coach app shell — desktop-first.
 * Left sidebar + main content area.
 * Sidebar collapses on mobile via CoachSidebar internal state.
 */
export default function CoachAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CoachWorkspaceProvider>
      <div className="min-h-screen bg-vanta-obsidian flex">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:rounded-sm focus:px-4 focus:py-2 focus:bg-vanta-black focus:text-vanta-white focus:ring-2 focus:ring-signal-blue focus:ring-offset-2 focus:ring-offset-vanta-black focus:outline-none"
        >
          Skip to main content
        </a>
        <CoachSidebar />
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto min-w-0">{children}</main>
      </div>
    </CoachWorkspaceProvider>
  );
}
