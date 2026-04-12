import { FLAGS } from "@/config/feature-flags";
import { AthleteCompareScreen } from "@/components/athlete/demo-screens";
import { RealCompareScreen } from "@/components/athlete/compare-screen";

export const metadata = { title: "Compare Reps" };

export default function CompareRepPage() {
  if (FLAGS.demoMode) {
    return <AthleteCompareScreen />;
  }

  return <RealCompareScreen />;
}
