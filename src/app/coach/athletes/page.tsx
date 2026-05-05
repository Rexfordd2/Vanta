import { CoachAthletesScreen } from "@/components/coach/coach-screens";
import { BRAND } from "@/config/brand";

export const metadata = { title: BRAND.nav.coach.roster };

export default function CoachAthletesPage() {
  return <CoachAthletesScreen />;
}
