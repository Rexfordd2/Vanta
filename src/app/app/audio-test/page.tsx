import { CaptureAudioTestPanel } from "@/components/athlete/capture-audio-test";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";

export const metadata = {
  title: "Audio Test",
  robots: { index: false, follow: false },
};

/**
 * Hidden diagnostic route for capture audio — not linked from main nav.
 * Visit /app/audio-test directly during QA.
 */
export default function AudioTestPage() {
  return (
    <>
      <AthleteHeader title="Audio Test" back={{ href: "/app/grade", label: "Grade" }} />
      <main className={athleteMainStack()}>
        <CaptureAudioTestPanel />
      </main>
    </>
  );
}
