import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaCrewScreen } from "@/components/arena/arena-crew-screen";

interface Props {
  params: Promise<{ crewId: string }>;
}

export const metadata = { title: "Crew | Arena" };

export default async function ArenaCrewDetailPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { crewId } = await params;
  return <ArenaCrewScreen crewId={crewId} />;
}
