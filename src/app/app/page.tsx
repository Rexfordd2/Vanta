import { AthleteHomeScreen } from "@/components/athlete/demo-screens";
import { BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import { getSoloStatusAction } from "@/app/app/solo-actions";
import { loadSoloAccess } from "@/app/app/solo-access";
import type { SoloAccess } from "@/components/solo/solo-links";

export const metadata = { title: BRAND.nav.athlete.home };

/** Solo mode applies only with its switch on and for an athlete with no team. */
async function loadSolo(): Promise<SoloAccess | null> {
  if (!FLAGS.soloMode || FLAGS.demoMode) return null;
  try {
    const status = await getSoloStatusAction();
    return status.solo ? await loadSoloAccess() : null;
  } catch {
    return null;
  }
}

export default async function AthleteDashboardPage() {
  return <AthleteHomeScreen solo={await loadSolo()} />;
}
