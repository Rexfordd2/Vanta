import { CoachReviewRepScreen } from "@/components/coach/coach-screens";

export const metadata = { title: "Review Rep" };

interface Props {
  params: Promise<{ repId: string }>;
}

/** Coach review and override page for a single rep. */
export default async function CoachReviewRepPage({ params }: Props) {
  const { repId } = await params;
  return <CoachReviewRepScreen repId={repId} />;
}
