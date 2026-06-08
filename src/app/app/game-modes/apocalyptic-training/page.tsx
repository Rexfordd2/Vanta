import { redirect } from "next/navigation";
import type { Route } from "next";
import { FLAGS } from "@/config/feature-flags";
import { getTrainingGameMode } from "@/lib/game/training-game-config";
import { GameModeDetailScreen } from "@/components/game-modes/game-mode-screens";

export const metadata = { title: "Apocalyptic Training" };

export default function ApocalypticTrainingPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const mode = getTrainingGameMode("apocalyptic-training");
  if (!mode) {
    redirect("/app/game-modes" as Route);
  }
  return <GameModeDetailScreen mode={mode} />;
}
