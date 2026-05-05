import type { Route } from "next";
import { FLAGS } from "@/config/feature-flags";
import { CoachTopBar } from "@/components/nav/coach-nav";
import { EmptyState } from "@/components/ui/empty-state";
import { CoachSettingsScreen } from "@/components/coach/coach-settings-screen";
import { BRAND } from "@/config/brand";

const SETTINGS_CRUMBS: readonly { label: string; href?: Route }[] = [
  { label: BRAND.nav.coach.dashboard, href: "/coach" },
  { label: "Settings" },
];

export const metadata = { title: "Settings" };

/** /coach/settings — profile and password management for coaches. */
export default function CoachSettingsPage() {
  if (FLAGS.demoMode) {
    return (
      <div className="coach-page-shell">
        <CoachTopBar title="Settings" crumbs={[...SETTINGS_CRUMBS]} />
        <EmptyState
          title="Settings stay in your account session."
          description="Demo explores the coach workspace locally. Sign in to edit profile or password securely."
          action={{ label: `Back to ${BRAND.nav.coach.dashboard}`, href: "/coach" }}
        />
      </div>
    );
  }

  return <CoachSettingsScreen />;
}
