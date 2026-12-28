import { Suspense } from "react";
import { BRAND } from "@/config/brand";
import { FLAGS, liveFormCoachEnabled } from "@/config/feature-flags";
import { AthleteFlowErrorBoundary } from "@/components/athlete/athlete-flow-error-boundary";
import { GradeClipScreen } from "@/components/athlete/grade-clip-screen";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

export const metadata = { title: BRAND.nav.athlete.grade };

/**
 * The live form coach is an adults-only beta. It is offered only when its
 * switch and the live camera are on and the athlete's saved age band is
 * 18_plus. Any error, demo mode or a missing age band leaves it off.
 */
async function loadLiveFormCoachAccess(): Promise<boolean> {
  if (!liveFormCoachEnabled() || FLAGS.demoMode) return false;
  try {
    const access = await getArenaAdultBetaAccessAction();
    return access.allowed;
  } catch {
    return false;
  }
}

export default async function GradeClipPage() {
  const liveFormCoach = await loadLiveFormCoachAccess();
  return (
    <Suspense>
      <AthleteFlowErrorBoundary context="grade">
        <GradeClipScreen liveFormCoach={liveFormCoach} />
      </AthleteFlowErrorBoundary>
    </Suspense>
  );
}
