import { FLAGS } from "@/config/feature-flags";
import { AthleteRepResultScreen } from "@/components/athlete/demo-screens";
import { RealRepResultScreen } from "@/components/athlete/result-screen";

export const metadata = { title: "Rep Result" };

export default function RepResultPage() {
  if (FLAGS.demoMode) {
    return <AthleteRepResultScreen />;
  }

  return <RealRepResultScreen />;
}
