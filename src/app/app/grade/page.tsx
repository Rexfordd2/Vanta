import { Suspense } from "react";
import { BRAND } from "@/config/brand";
import { FLAGS, liveCoachEngineEnabled, liveFormCoachEnabled } from "@/config/feature-flags";
import { AthleteFlowErrorBoundary } from "@/components/athlete/athlete-flow-error-boundary";
import { GradeClipScreen } from "@/components/athlete/grade-clip-screen";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";
import { loadMovementLabAccess } from "@/app/app/grade/movement-lab/access";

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

/** Rep Analysis link: its own switch plus the same adults-only check. */
async function loadRepAnalysisAccess(): Promise<boolean> {
  if (!FLAGS.repAnalysis || FLAGS.demoMode) return false;
  try {
    return (await getArenaAdultBetaAccessAction()).allowed;
  } catch {
    return false;
  }
}

/**
 * Movement Lab link: its own switch plus the same adults-only check. It also
 * shows when no age group is on file yet, because the lab asks for one.
 */
async function loadMovementLabLink(): Promise<boolean> {
  return (await loadMovementLabAccess()) !== "closed";
}

export default async function GradeClipPage() {
  const [liveFormCoach, repAnalysis, movementLab] = await Promise.all([
    loadLiveFormCoachAccess(),
    loadRepAnalysisAccess(),
    loadMovementLabLink(),
  ]);
  // The live coach engine rides on the same adults-only gate as the form coach.
  const liveCoach = {
    enabled: liveFormCoach && liveCoachEngineEnabled(),
    experimentalAllowed: liveFormCoach && FLAGS.liveCoachExperimental,
  };
  return (
    <Suspense>
      <AthleteFlowErrorBoundary context="grade">
        <GradeClipScreen liveFormCoach={liveFormCoach} liveCoach={liveCoach} repAnalysis={repAnalysis} movementLab={movementLab} />
      </AthleteFlowErrorBoundary>
    </Suspense>
  );
}
