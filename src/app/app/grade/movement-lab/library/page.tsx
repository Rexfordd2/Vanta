import { notFound } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { ExerciseLibraryScreen } from "@/components/exercise-library/exercise-library-screen";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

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
      <AthleteHeader title="Exercise library" back={{ href: "/app/grade/movement-lab", label: "Movement lab" }} />
      <main className={athleteMainStack()}>
        <ExerciseLibraryScreen />
      </main>
    </>
  );
}
