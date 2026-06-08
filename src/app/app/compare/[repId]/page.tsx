import { FLAGS } from "@/config/feature-flags";
import { AthleteCompareScreen } from "@/components/athlete/demo-screens";
import { RealCompareScreen } from "@/components/athlete/compare-screen";
import { requireAthleteRepAccessOr404 } from "@/lib/server/athlete-rep-access";

export const metadata = { title: "Compare Reps" };

interface Props {
  params: Promise<{ repId: string }>;
}

export default async function CompareRepPage({ params }: Props) {
  if (FLAGS.demoMode) {
    return <AthleteCompareScreen />;
  }

  const { repId } = await params;
  await requireAthleteRepAccessOr404(repId, `/app/compare/${repId}`);

  return <RealCompareScreen />;
}
