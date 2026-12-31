import { notFound } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { ExerciseLibraryScreen } from "@/components/exercise-library/exercise-library-screen";
import { AdultAgeGroupStep } from "@/components/arena/adult-age-group-step";
import { loadMovementLabAccess } from "@/app/app/grade/movement-lab/access";

export const metadata = {
  title: "Exercise library",
  robots: { index: false, follow: false },
};

/**
 * The exercise library: every exercise in the sheet, each opening in Movement Lab for a camera grade.
 * Behind the Movement Lab switch (NEXT_PUBLIC_ENABLE_MOVEMENT_LAB, off by
 * default) and adults only, like the lab itself.
 */
export default async function ExerciseLibraryPage() {
  const access = await loadMovementLabAccess();
  if (access === "closed") notFound();
  if (access === "needs_age") {
    return (
      <>
        <AthleteHeader title="Exercise library" back={{ href: "/app/grade/movement-lab", label: "Movement lab" }} />
        <main className={athleteMainStack()}>
          <AdultAgeGroupStep feature="Movement Lab" />
        </main>
      </>
    );
  }
  return (
    <>
      <AthleteHeader title="Exercise library" back={{ href: "/app/grade/movement-lab", label: "Movement lab" }} />
      <main className={athleteMainStack()}>
        <ExerciseLibraryScreen />
      </main>
    </>
  );
}
