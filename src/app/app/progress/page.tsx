import { AthleteProgressScreen } from "@/components/athlete/demo-screens";
import { BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import { getSoloStatusAction } from "@/app/app/solo-actions";

export const metadata = { title: BRAND.nav.athlete.progress };

export default async function ProgressPage() {
  const solo = FLAGS.soloMode ? await getSoloStatusAction().then((r) => r.solo, () => false) : false;
  return <AthleteProgressScreen solo={solo} />;
}
