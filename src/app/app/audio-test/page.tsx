import { CaptureAudioTestPanel } from "@/components/athlete/capture-audio-test";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";

export const metadata = {
  title: "Audio Test",
  robots: { index: false, follow: false },
};

/**
 * Diagnostic route for capture audio, linked from Settings > Labs.
 */
export default function AudioTestPage() {
  return (
    <>
      <AthleteHeader title="Audio Test" back={{ href: "/app/settings", label: "Settings" }} />
      <main className={athleteMainStack()}>
        <CaptureAudioTestPanel />
      </main>
    </>
  );
}
