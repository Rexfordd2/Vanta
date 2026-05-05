import { AthleteProgressScreen } from "@/components/athlete/demo-screens";
import { BRAND } from "@/config/brand";

export const metadata = { title: BRAND.nav.athlete.progress };

export default function ProgressPage() {
  return <AthleteProgressScreen />;
}
