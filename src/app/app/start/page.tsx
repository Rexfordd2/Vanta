import { notFound, redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { SoloSetupScreen } from "@/components/solo/solo-setup-screen";
import { getSoloStatusAction } from "@/app/app/solo-actions";
import { loadSoloAccess } from "@/app/app/solo-access";

export const metadata = {
  title: "Set up your training",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Solo mode setup (NEXT_PUBLIC_ENABLE_SOLO_MODE, off by default): 3 taps and a
 * first session for athletes training on their own, whether or not they are on
 * a team. Anyone else (coaches, errors) goes back to Today.
 */
export default async function SoloStartPage() {
  if (!FLAGS.soloMode || FLAGS.demoMode) notFound();
  const status = await getSoloStatusAction().catch(() => ({ solo: false, teamAthlete: false }));
  if (!status.solo && !status.teamAthlete) redirect("/app");
  const access = await loadSoloAccess();
  return (
    <>
      <AthleteHeader title="Set up" back={{ href: "/app", label: "Today" }} />
      <main className={athleteMainStack()}>
        <SoloSetupScreen access={access} />
      </main>
    </>
  );
}
