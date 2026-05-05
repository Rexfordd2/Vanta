import { AthleteHomeScreen } from "@/components/athlete/demo-screens";
import { BRAND } from "@/config/brand";

export const metadata = { title: BRAND.nav.athlete.home };

export default function AthleteDashboardPage() {
  return <AthleteHomeScreen />;
}
