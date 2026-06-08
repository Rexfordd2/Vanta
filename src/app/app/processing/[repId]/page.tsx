import { FLAGS } from "@/config/feature-flags";
import { AthleteProcessingScreen } from "@/components/athlete/demo-screens";
import { AthleteFlowErrorBoundary } from "@/components/athlete/athlete-flow-error-boundary";
import { RealProcessingScreen } from "@/components/athlete/processing-screen";
import { requireAthleteRepAccessOr404 } from "@/lib/server/athlete-rep-access";

export const metadata = { title: "Analyzing…" };

/**
 * /app/processing/[repId]
 *
 * Routes to the demo screen in demo mode (seeded data, no DB) or the real
 * production screen that loads the rep_captures row, verifies athlete access,
 * and drives the analysis handoff lifecycle.
 */
interface Props {
  params: Promise<{ repId: string }>;
}

export default async function ProcessingPage({ params }: Props) {
  if (FLAGS.demoMode) {
    return <AthleteProcessingScreen />;
  }

  const { repId } = await params;
  await requireAthleteRepAccessOr404(repId, `/app/processing/${repId}`);

  return (
    <AthleteFlowErrorBoundary context="processing">
      <RealProcessingScreen />
    </AthleteFlowErrorBoundary>
  );
}
