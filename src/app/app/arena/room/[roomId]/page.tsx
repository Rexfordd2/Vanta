import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaRoomScreen } from "@/components/arena/arena-room-screen";

interface Props {
  params: Promise<{ roomId: string }>;
}

export const metadata = { title: "Room | Arena" };

export default async function ArenaRoomPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { roomId } = await params;
  return <ArenaRoomScreen roomId={roomId} />;
}
