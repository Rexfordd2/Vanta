import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { GameModesHubScreen } from "@/components/game-modes/game-mode-screens";

export const metadata = { title: "Game Modes" };

export default function GameModesHubPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <GameModesHubScreen />;
}
