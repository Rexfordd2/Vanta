import { FLAGS } from "@/config/feature-flags";
import { AthleteSessionSummaryScreen } from "@/components/athlete/demo-screens";
import { RealSessionScreen } from "@/components/athlete/session-screen";

export const metadata = { title: "Session" };

export default function SessionPage() {
  if (FLAGS.demoMode) {
    return <AthleteSessionSummaryScreen />;
  }

  return <RealSessionScreen />;
}
