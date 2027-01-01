import { AthleteHomeScreen } from "@/components/athlete/demo-screens";
import { BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import { getSoloStatusAction } from "@/app/app/solo-actions";
import { loadSoloAccess } from "@/app/app/solo-access";
import type { SoloAccess } from "@/components/solo/solo-links";

export const metadata = { title: BRAND.nav.athlete.home };

interface SoloToday {
  solo: SoloAccess | null;
  trainAlone: SoloAccess | null;
}

/**
 * With the Solo switch on, an athlete with no team gets the solo Today screen,
 * and an athlete on a team keeps the team screen plus a "Train on my own" card.
 */
async function loadSolo(): Promise<SoloToday> {
  const none = { solo: null, trainAlone: null };
  if (!FLAGS.soloMode || FLAGS.demoMode) return none;
  try {
    const status = await getSoloStatusAction();
    if (status.solo) return { solo: await loadSoloAccess(), trainAlone: null };
    if (status.teamAthlete) return { solo: null, trainAlone: await loadSoloAccess() };
    return none;
  } catch {
    return none;
  }
}

export default async function AthleteDashboardPage() {
  const { solo, trainAlone } = await loadSolo();
  return <AthleteHomeScreen solo={solo} trainAlone={trainAlone} />;
}
