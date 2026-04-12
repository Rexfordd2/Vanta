import { FLAGS } from "@/config/feature-flags";
import { RealSettingsScreen } from "@/components/athlete/settings-screen";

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
      <main className="flex-1 px-4 py-8 flex flex-col items-center justify-center">
        <p className="text-vanta-smoke text-sm text-center">
          Settings are not available in demo mode.
        </p>
      </main>
    );
  }

  return <RealSettingsScreen />;
}
