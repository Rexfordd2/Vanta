import { notFound } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { VoiceLab } from "@/components/voice/voice-lab";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

export const metadata = {
  title: "Voice lab",
  robots: { index: false, follow: false },
};

/**
 * Preview-only voice lab (NEXT_PUBLIC_ENABLE_VOICE_LAB). Voice commands are
 * tried with tapped or typed phrases; the microphone is never used. Adults
 * only, like the other camera and audio betas. Linked from Settings > Labs.
 */
export default async function VoiceLabPage() {
  if (!FLAGS.voiceLab || FLAGS.demoMode) notFound();
  let allowed = false;
  try {
    allowed = (await getArenaAdultBetaAccessAction()).allowed;
  } catch {
    allowed = false;
  }
  if (!allowed) notFound();
  return (
    <>
      <AthleteHeader title="Voice lab" back={{ href: "/app/settings", label: "Settings" }} />
      <main className={athleteMainStack()}>
        <VoiceLab />
      </main>
    </>
  );
}
