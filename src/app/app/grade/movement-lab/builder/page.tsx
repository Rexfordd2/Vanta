import { notFound } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { WorkoutBuilderScreen } from "@/components/exercise-library/workout-builder-screen";
import { AdultAgeGroupStep } from "@/components/arena/adult-age-group-step";
import { loadMovementLabAccess } from "@/app/app/grade/movement-lab/access";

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
  const access = await loadMovementLabAccess();
  if (access === "closed") notFound();
  if (access === "needs_age") {
    return (
      <>
        <AthleteHeader title="Workout builder" back={{ href: "/app/grade/movement-lab", label: "Movement lab" }} />
        <main className={athleteMainStack()}>
          <AdultAgeGroupStep feature="Movement Lab" />
        </main>
      </>
    );
  }
  return (
    <>
      <AthleteHeader title="Workout builder" back={{ href: "/app/grade/movement-lab", label: "Movement lab" }} />
      <main className={athleteMainStack()}>
        <WorkoutBuilderScreen />
      </main>
    </>
  );
}
