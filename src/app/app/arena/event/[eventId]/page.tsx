import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaEventScreen } from "@/components/arena/arena-event-screen";

interface Props {
  params: Promise<{ eventId: string }>;
}

export const metadata = { title: "Event | Arena" };

export default async function ArenaEventDetailPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { eventId } = await params;
  return <ArenaEventScreen eventId={eventId} />;
}
