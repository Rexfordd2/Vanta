import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaEventHubScreen } from "@/components/arena/arena-event-hub-screen";

export const metadata = { title: "Event | Arena" };

export default function ArenaEventPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <ArenaEventHubScreen />;
}
