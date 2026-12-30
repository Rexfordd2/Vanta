import { notFound } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { MovementLabScreen } from "@/components/movement-lab/movement-lab-screen";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

export const metadata = {
  title: "Movement lab",
  robots: { index: false, follow: false },
};

/**
 * Movement Lab (NEXT_PUBLIC_ENABLE_MOVEMENT_LAB, off by default). Adults
 * only, like the other camera betas. The clip is read on the device; only
 * personal bests are kept, in this browser. Nothing is uploaded or added to
 * the athlete's grade.
 */
export default async function MovementLabPage({
  searchParams,
}: {
  searchParams?: Promise<{ sport?: string | string[]; idea?: string | string[] }>;
} = {}) {
  if (!FLAGS.movementLab || FLAGS.demoMode) notFound();
  let allowed = false;
  try {
    allowed = (await getArenaAdultBetaAccessAction()).allowed;
  } catch {
    allowed = false;
  }
  if (!allowed) notFound();
  const params = (await searchParams) ?? {};
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  return (
    <>
      <AthleteHeader title="Movement lab" back={{ href: "/app/grade", label: "Grade" }} />
      <main className={athleteMainStack()}>
        <MovementLabScreen initialSport={first(params.sport)} initialIdeaId={first(params.idea)} />
      </main>
    </>
  );
}
