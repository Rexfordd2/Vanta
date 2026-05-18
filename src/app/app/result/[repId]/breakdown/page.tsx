import { FLAGS } from "@/config/feature-flags";
import { AthleteBreakdownScreen } from "@/components/athlete/demo-screens";
import { AthleteFlowErrorBoundary } from "@/components/athlete/athlete-flow-error-boundary";
import { RealBreakdownScreen } from "@/components/athlete/result-screen";

export const metadata = { title: "Full Breakdown" };

export default function BreakdownPage() {
  if (FLAGS.demoMode) {
    return <AthleteBreakdownScreen />;
  }

  return (
    <AthleteFlowErrorBoundary context="result">
      <RealBreakdownScreen />
    </AthleteFlowErrorBoundary>
  );
}
