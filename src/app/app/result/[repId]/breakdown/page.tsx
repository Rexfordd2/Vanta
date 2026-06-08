import { FLAGS } from "@/config/feature-flags";
import { AthleteBreakdownScreen } from "@/components/athlete/demo-screens";
import { AthleteFlowErrorBoundary } from "@/components/athlete/athlete-flow-error-boundary";
import { RealBreakdownScreen } from "@/components/athlete/result-screen";
import { requireAthleteRepAccessOr404 } from "@/lib/server/athlete-rep-access";

export const metadata = { title: "Full Breakdown" };

interface Props {
  params: Promise<{ repId: string }>;
}

export default async function BreakdownPage({ params }: Props) {
  if (FLAGS.demoMode) {
    return <AthleteBreakdownScreen />;
  }

  const { repId } = await params;
  await requireAthleteRepAccessOr404(repId, `/app/result/${repId}/breakdown`);

  return (
    <AthleteFlowErrorBoundary context="result">
      <RealBreakdownScreen />
    </AthleteFlowErrorBoundary>
  );
}
