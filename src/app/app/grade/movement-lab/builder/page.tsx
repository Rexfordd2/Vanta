import { notFound } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { WorkoutBuilderScreen } from "@/components/exercise-library/workout-builder-screen";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

export const metadata = {
  title: "Workout builder",
  robots: { index: false, follow: false },
};

/**
 * Workout builder: a session by goal, level and intent, built from the exercise library. Saved workouts stay in this browser.
 * Behind the Movement Lab switch (NEXT_PUBLIC_ENABLE_MOVEMENT_LAB, off by
 * default) and adults only, like the lab itself.
 */
export default async function WorkoutBuilderPage() {
  if (!FLAGS.movementLab || FLAGS.demoMode) notFound();
  let allowed = false;
  try {
    allowed = (await getArenaAdultBetaAccessAction()).allowed;
  } catch {
    allowed = false;
  }
  if (!allowed) notFound();
  return (
    <>
      <AthleteHeader title="Workout builder" back={{ href: "/app/grade/movement-lab", label: "Movement lab" }} />
      <main className={athleteMainStack()}>
        <WorkoutBuilderScreen />
      </main>
    </>
  );
}
