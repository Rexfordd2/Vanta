import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaRoomDisplayScreen } from "@/components/arena/arena-room-display-screen";

interface Props {
  params: Promise<{ roomId: string }>;
}

export const metadata = { title: "Arena display" };

export default async function ArenaRoomDisplayPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { roomId } = await params;
  return <ArenaRoomDisplayScreen roomId={roomId} />;
}
