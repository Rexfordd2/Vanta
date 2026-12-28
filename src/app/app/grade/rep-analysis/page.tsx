import { notFound } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { RepAnalysisScreen } from "@/components/rep-analysis/rep-analysis-screen";
import { getRepAnalysisAccessAction } from "@/app/app/rep-analysis-actions";

export const metadata = {
  title: "Rep analysis",
  robots: { index: false, follow: false },
};

/**
 * Rep Analysis (NEXT_PUBLIC_ENABLE_REP_ANALYSIS, off by default). Adults
 * only, like the other camera betas. The clip is read on the device; nothing
 * is uploaded, saved or added to the athlete's grade.
 */
export default async function RepAnalysisPage() {
  if (!FLAGS.repAnalysis || FLAGS.demoMode) notFound();
  let access: Awaited<ReturnType<typeof getRepAnalysisAccessAction>> = { allowed: false, heightCm: null };
  try {
    access = await getRepAnalysisAccessAction();
  } catch {
    access = { allowed: false, heightCm: null };
  }
  if (!access.allowed) notFound();
  return (
    <>
      <AthleteHeader title="Rep analysis" back={{ href: "/app/grade", label: "Grade" }} />
      <main className={athleteMainStack()}>
        <RepAnalysisScreen savedHeightCm={access.heightCm} experimentalAllowed={FLAGS.liveCoachExperimental} />
      </main>
    </>
  );
}
