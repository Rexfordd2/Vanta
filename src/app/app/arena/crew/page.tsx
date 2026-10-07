import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaCrewHubScreen } from "@/components/arena/arena-crew-hub-screen";

export const metadata = { title: "Crews | Arena" };

export default function ArenaCrewPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <ArenaCrewHubScreen />;
}
