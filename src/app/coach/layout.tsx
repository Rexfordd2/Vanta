import type { Metadata } from "next";
import { BRAND } from "@/config/brand";
import { CoachWorkspaceProvider } from "@/components/coach/coach-workspace-provider";
import { CoachWorkspaceSyncBanner } from "@/components/coach/coach-workspace-sync-banner";
import { CoachSidebar } from "@/components/nav/coach-nav";
import { SkipToContent } from "@/components/shell/skip-to-content";

export const metadata: Metadata = {
  title: {
    default: "Coach OS",
    template: `%s | ${BRAND.name} Coach`,
  },
};

/**
 * Coach app shell — sidebar + main stage with capped width for dashboard focus.
 */
export default function CoachAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CoachWorkspaceProvider>
      <div className="app-shell-coach flex min-h-screen bg-depth text-fg antialiased">
        <SkipToContent ringOffset="depth" />
        <CoachSidebar />
        <main
          id="main-content"
          tabIndex={-1}
          className="app-shell-coach-main flex-1 min-w-0 overflow-auto border-l border-edge/40 outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue/80 focus-visible:ring-offset-2 focus-visible:ring-offset-depth max-md:pb-[max(1rem,env(safe-area-inset-bottom,0px))] max-md:pt-[max(3.5rem,calc(env(safe-area-inset-top,0px)+3rem))] max-md:pl-[max(4.25rem,calc(1rem+2.75rem+0.75rem+env(safe-area-inset-left,0px)))] max-md:pr-4"
        >
          <div className="coach-app-stage min-h-full">
            <CoachWorkspaceSyncBanner />
            {children}
          </div>
        </main>
      </div>
    </CoachWorkspaceProvider>
  );
}
