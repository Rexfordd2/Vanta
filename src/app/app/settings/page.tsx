import type { Route } from "next";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { EmptyState } from "@/components/ui/empty-state";
import { RealSettingsScreen } from "@/components/athlete/settings-screen";
import { BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";

export const metadata = { title: "Settings" };

/**
 * /app/settings
 *
 * Account and profile management for authenticated athletes.
 * Demo mode renders a notice since there is no auth user to update.
 */
export default function SettingsPage() {
  if (FLAGS.demoMode) {
    return (
      <>
        <AthleteHeader
          title="Settings"
          back={{ href: "/app" as Route, label: BRAND.nav.athlete.home }}
        />
        <main className="app-athlete-track flex flex-1 flex-col px-4 py-8">
          <EmptyState
            title="Settings stay in your account session."
            description="Demo explores capture locally. Sign in to edit profile or password securely."
            action={{ label: "Back to workspace", href: "/app" }}
          />
        </main>
      </>
    );
  }

  return <RealSettingsScreen />;
}
