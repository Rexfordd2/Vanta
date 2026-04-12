import { FLAGS } from "@/config/feature-flags";
import { CoachSettingsScreen } from "@/components/coach/coach-settings-screen";

export const metadata = { title: "Settings" };

/** /coach/settings — profile and password management for coaches. */
export default function CoachSettingsPage() {
  if (FLAGS.demoMode) {
    return (
      <main className="flex-1 px-4 py-8 flex flex-col items-center justify-center">
        <p className="text-vanta-smoke text-sm text-center">
          Settings are not available in demo mode.
        </p>
      </main>
    );
  }

  return <CoachSettingsScreen />;
}
