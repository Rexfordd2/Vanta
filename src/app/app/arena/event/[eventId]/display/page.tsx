import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaEventDisplayScreen } from "@/components/arena/arena-event-display-screen";

interface Props {
  params: Promise<{ eventId: string }>;
}

export const metadata = { title: "Arena event display" };

export default async function ArenaEventDisplayPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { eventId } = await params;
  return <ArenaEventDisplayScreen eventId={eventId} />;
}
