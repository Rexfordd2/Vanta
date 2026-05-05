import { CoachReviewQueueScreen } from "@/components/coach/coach-screens";
import { BRAND } from "@/config/brand";

export const metadata = { title: BRAND.nav.coach.queue };

export default function CoachReviewQueuePage() {
  return <CoachReviewQueueScreen />;
}
