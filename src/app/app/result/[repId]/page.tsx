import { FLAGS } from "@/config/feature-flags";
import { AthleteRepResultScreen } from "@/components/athlete/demo-screens";
import { AthleteFlowErrorBoundary } from "@/components/athlete/athlete-flow-error-boundary";
import { RealRepResultScreen } from "@/components/athlete/result-screen";

export const metadata = { title: "Rep Result" };

export default function RepResultPage() {
  if (FLAGS.demoMode) {
    return <AthleteRepResultScreen />;
  }

  return (
    <AthleteFlowErrorBoundary context="result">
      <RealRepResultScreen />
    </AthleteFlowErrorBoundary>
  );
}
