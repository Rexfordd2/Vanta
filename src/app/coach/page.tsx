import { CoachDashboardScreen } from "@/components/coach/coach-screens";
import { BRAND } from "@/config/brand";

export const metadata = { title: BRAND.nav.coach.dashboard };

export default function CoachDashboardPage() {
  return <CoachDashboardScreen />;
}
