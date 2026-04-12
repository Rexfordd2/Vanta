import { FLAGS } from "@/config/feature-flags";
import { AthleteBreakdownScreen } from "@/components/athlete/demo-screens";
import { RealBreakdownScreen } from "@/components/athlete/result-screen";

export const metadata = { title: "Full Breakdown" };

export default function BreakdownPage() {
  if (FLAGS.demoMode) {
    return <AthleteBreakdownScreen />;
  }

  return <RealBreakdownScreen />;
}
