import { CoachAthleteDetailScreen } from "@/components/coach/coach-screens";

export const metadata = { title: "Athlete" };

interface Props {
  params: Promise<{ athleteId: string }>;
}

export default async function CoachAthleteDetailPage({ params }: Props) {
  const { athleteId } = await params;

  return <CoachAthleteDetailScreen athleteId={athleteId} />;
}
