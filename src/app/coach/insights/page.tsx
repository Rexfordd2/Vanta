import { CoachInsightsScreen } from "@/components/coach/coach-screens";
import { BRAND } from "@/config/brand";

export const metadata = { title: BRAND.nav.coach.trends };

export default function CoachInsightsPage() {
  return <CoachInsightsScreen />;
}
